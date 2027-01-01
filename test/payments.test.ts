import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { Types } from "mongoose";
import { API_URL, CLIENT_URL, cleanUp, createUser, request, resetLimits, WEBHOOK_SECRET } from "./helpers.js";

const { stripe } = await import("../src/config/stripe.js");
const { addDays, bookableDates } = await import("../src/config/salon.js");
const { Appointment, prepareAppointments } = await import("../src/models/appointment.js");
const { Service } = await import("../src/models/service.js");
const { Transaction } = await import("../src/models/transaction.js");
if (!stripe) throw new Error("The tests set a made-up key, so Stripe should be there.");
const { sessions } = stripe.checkout;

const customer = await createUser({ name: "Paying Customer" });
const other = await createUser();
const admin = await createUser({ role: "admin" });
const service = await Service.create({
  serviceName: "Payment test service",
  category: "Makeup",
  description: "Only used by the payment tests.",
  price: 60.35,
  duration: 30,
  image: "https://i.ibb.co/test/photo.jpg",
  status: "inactive",
});

cleanUp(() => Transaction.deleteMany({ customerId: customer.id }));
cleanUp(() => Appointment.deleteMany({ serviceId: service._id }));
cleanUp(() => Service.deleteOne({ _id: service._id }));
await prepareAppointments();

afterEach(() => mock.restoreAll());

// Far from the dates in the other test files.
let day = 301 + Math.floor(Math.random() * 30);
const book = (values: Record<string, unknown> = {}) =>
  Appointment.create({
    serviceId: service._id,
    customerId: customer.id,
    appointmentDate: addDays(bookableDates().today, day++),
    timeSlot: "10:00",
    servicePrice: 60.35,
    status: "confirmed",
    ...values,
  });
const reload = (id: Types.ObjectId) =>
  Appointment.findById(id).select("+checkoutSessionId").orFail().lean();

const newSessionId = () => `cs_test_${new Types.ObjectId()}`;
const pay = (id: Types.ObjectId, token?: string) =>
  request(`/appointments/${id}/checkout`, { method: "POST", token });

// ---- Stripe's side, replaced ----

type Session = { id: string; url: string | null; status: string };

function replaceStripe(answers: { create?: Session; retrieve?: Session } = {}) {
  const session = { id: newSessionId(), url: "https://checkout.stripe.com/c/pay/new", status: "open" };
  const replace = (name: "create" | "retrieve" | "expire", answer: Session) =>
    mock.method(sessions, name, (async () => answer) as never);
  return {
    session,
    create: replace("create", answers.create ?? session),
    retrieve: replace("retrieve", answers.retrieve ?? session),
    expire: replace("expire", { ...session, status: "expired" }),
  };
}

type Booked = Awaited<ReturnType<typeof book>>;

const completed = (appointment: Booked, changes: Record<string, unknown> = {}) => ({
  id: newSessionId(),
  object: "checkout.session",
  payment_status: "paid",
  amount_total: 6035,
  currency: "usd",
  metadata: { appointmentId: appointment.id, customerId: customer.id.toString() },
  ...changes,
});

async function sendEvent(
  session: object,
  {
    type = "checkout.session.completed",
    secret = WEBHOOK_SECRET,
    timestamp,
    changeBody = (body: string) => body,
    signature,
  }: {
    type?: string;
    secret?: string;
    timestamp?: number;
    changeBody?: (body: string) => string;
    signature?: string;
  } = {},
) {
  const payload = JSON.stringify({ id: "evt_test", object: "event", type, data: { object: session } });
  const header =
    signature ?? stripe!.webhooks.generateTestHeaderString({ payload, secret, timestamp } as never);
  const response = await fetch(`${API_URL}/webhooks/stripe`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Stripe-Signature": header },
    body: changeBody(payload),
  });
  return response.status;
}

// ---- Checkout ----

beforeEach(async () => void (await resetLimits()));

test("Checkout charges the saved price, in cents", async () => {
  const appointment = await book();
  const { create, session } = replaceStripe();
  // A price in the request body is ignored.
  const { status, body } = await request(`/appointments/${appointment.id}/checkout`, {
    method: "POST",
    token: customer.token,
    body: { amount: 1, servicePrice: 1 },
  });
  assert.equal(status, 201);
  assert.deepEqual(body, { url: session.url });

  const [params] = create.mock.calls[0]!.arguments as unknown as [Record<string, any>];
  assert.equal(params.line_items[0].price_data.unit_amount, 6035);
  assert.equal(params.line_items[0].price_data.currency, "usd");
  assert.equal(params.metadata.appointmentId, appointment.id);
  // Cards only, and never in another currency.
  assert.deepEqual(params.allowed_payment_method_types, ["card"]);
  assert.equal(params.wallet_options.link.display, "never");
  assert.equal(params.adaptive_pricing.enabled, false);
  assert.equal(params.success_url, `${CLIENT_URL}/payment/success?session_id={CHECKOUT_SESSION_ID}`);
  assert.equal(params.cancel_url, `${CLIENT_URL}/payment/cancel?appointment=${appointment.id}`);

  // Starting to pay doesn't make it Paid.
  const saved = await reload(appointment._id);
  assert.equal(saved.paymentStatus, "unpaid");
  assert.equal(saved.checkoutSessionId, session.id);
});

test("only a confirmed, unpaid appointment of your own can be paid for", async () => {
  const { create } = replaceStripe();
  const confirmed = await book();
  assert.equal((await pay(confirmed._id)).status, 401);
  assert.equal((await pay(confirmed._id, other.token)).status, 404);
  assert.equal((await pay(confirmed._id, admin.token)).status, 403);
  for (const values of [{ status: "pending" }, { status: "cancelled" }, { paymentStatus: "paid" }]) {
    const { status, body } = await pay((await book(values))._id, customer.token);
    assert.equal(status, 409, JSON.stringify(values));
    assert.equal(body.code, "not_payable");
  }
  assert.equal(create.mock.callCount(), 0);
});

test("an open Checkout page is used again, and an expired one is replaced", async () => {
  const appointment = await book();
  const first = replaceStripe();
  await pay(appointment._id, customer.token);
  const again = await pay(appointment._id, customer.token);
  assert.equal(again.body.url, first.session.url);
  assert.equal(first.create.mock.callCount(), 1);

  mock.restoreAll();
  const expired = { ...first.session, url: null, status: "expired" };
  const second = replaceStripe({ retrieve: expired });
  assert.equal((await pay(appointment._id, customer.token)).status, 201);
  assert.equal((await reload(appointment._id)).checkoutSessionId, second.session.id);
});

test("two clicks at once share one Checkout page", async () => {
  const appointment = await book();
  const { create, expire } = replaceStripe();
  const results = await Promise.all([1, 2].map(() => pay(appointment._id, customer.token)));
  for (const { status } of results) assert.ok(status === 200 || status === 201);
  const keys = create.mock.calls.map(
    ({ arguments: [, options] }) => (options as unknown as { idempotencyKey: string }).idempotencyKey,
  );
  assert.equal(new Set(keys).size, 1);
  assert.equal(expire.mock.callCount(), 0);
});

test("nobody can pay again while the webhook is on its way", async () => {
  const appointment = await book({ checkoutSessionId: newSessionId() });
  const { create } = replaceStripe({
    retrieve: { id: appointment.checkoutSessionId!, url: null, status: "complete" },
  });
  const { status, body } = await pay(appointment._id, customer.token);
  assert.equal(status, 409);
  assert.equal(body.code, "processing");
  assert.equal(create.mock.callCount(), 0);
});

test("a page that opens while the admin cancels is closed again", async () => {
  const appointment = await book();
  const { expire, session } = replaceStripe();
  mock.method(sessions, "create", (async () => {
    await Appointment.updateOne({ _id: appointment._id }, { status: "cancelled" });
    return session;
  }) as never);
  assert.equal((await pay(appointment._id, customer.token)).status, 409);
  assert.deepEqual(expire.mock.calls.map(({ arguments: [id] }) => id), [session.id]);
});

test("cancelling a confirmed appointment closes its Checkout page", async () => {
  const appointment = await book({ checkoutSessionId: newSessionId() });
  const { expire } = replaceStripe();
  const result = await request(`/admin/appointments/${appointment.id}/cancel`, {
    method: "PATCH",
    token: admin.token,
  });
  assert.equal(result.body.status, "cancelled");
  assert.equal(result.body.checkoutSessionId, undefined);
  assert.deepEqual(expire.mock.calls.map(({ arguments: [id] }) => id), [appointment.checkoutSessionId]);
});

test("a problem at Stripe gives a clear message without details", async () => {
  const appointment = await book();
  replaceStripe();
  mock.method(console, "error", () => {});
  mock.method(sessions, "create", (async () => {
    throw new Error("Invalid API Key provided: sk_test_secret");
  }) as never);
  const { status, body } = await pay(appointment._id, customer.token);
  assert.equal(status, 502);
  assert.doesNotMatch(JSON.stringify(body), /sk_test/);
});

// ---- The webhook ----

test("a signed event makes the appointment Paid and saves one transaction", async () => {
  const appointment = await book();
  const session = completed(appointment);
  assert.equal(await sendEvent(session), 200);
  assert.equal((await reload(appointment._id)).paymentStatus, "paid");

  const [saved, ...more] = await Transaction.find({ appointmentId: appointment._id }).lean();
  assert.equal(more.length, 0);
  assert.equal(saved?.amount, 60.35);
  assert.equal(saved?.currency, "usd");
  assert.equal(saved?.status, "paid");
  assert.equal(saved?.stripeSessionId, session.id);
  assert.equal(saved?.customerId.toString(), customer.id.toString());

  // The customer then sees when it was paid.
  const { body } = await request(`/appointments/${appointment.id}`, { token: customer.token });
  assert.equal(body.paymentStatus, "paid");
  assert.equal(body.paidAt, saved?.createdAt.toISOString());

  // The same event again, one after another and all at once, changes nothing.
  assert.equal(await sendEvent(session), 200);
  assert.deepEqual(await Promise.all([1, 2, 3].map(() => sendEvent(session))), [200, 200, 200]);
  assert.deepEqual(await Transaction.find({ appointmentId: appointment._id }).lean(), [saved]);
});

test("the first event can also arrive several times at once", async () => {
  const appointment = await book();
  const session = completed(appointment);
  assert.deepEqual(await Promise.all([1, 2, 3, 4].map(() => sendEvent(session))), [200, 200, 200, 200]);
  assert.equal(await Transaction.countDocuments({ appointmentId: appointment._id }), 1);
  assert.equal((await reload(appointment._id)).paymentStatus, "paid");
});

test("an event without a valid signature changes nothing", async () => {
  const appointment = await book();
  const session = completed(appointment);
  const hourAgo = Math.floor(Date.now() / 1000) - 3600;
  assert.equal(await sendEvent(session, { secret: "whsec_wrong" }), 400);
  assert.equal(await sendEvent(session, { signature: "t=1,v1=made-up" }), 400);
  assert.equal(await sendEvent(session, { signature: "" }), 400);
  assert.equal(await sendEvent(session, { timestamp: hourAgo }), 400);
  // Signed correctly, and then changed on the way.
  assert.equal(await sendEvent(session, { changeBody: (body) => body.replace("evt_test", "evt_best") }), 400);

  assert.equal((await reload(appointment._id)).paymentStatus, "unpaid");
  assert.equal(await Transaction.countDocuments({ appointmentId: appointment._id }), 0);
});

test("an event that doesn't match the appointment changes nothing", async () => {
  const appointment = await book();
  mock.method(console, "error", () => {});
  const wrong = [
    { amount_total: 1 },
    { amount_total: null },
    { currency: "bdt" },
    { metadata: { appointmentId: appointment.id, customerId: other.id.toString() } },
  ];
  for (const changes of wrong) {
    assert.equal(await sendEvent(completed(appointment, changes)), 400, JSON.stringify(changes));
  }
  assert.equal((await reload(appointment._id)).paymentStatus, "unpaid");
  assert.equal(await Transaction.countDocuments({ appointmentId: appointment._id }), 0);
});

test("events that aren't about a payment here are accepted and ignored", async () => {
  const appointment = await book();
  mock.method(console, "warn", () => {});
  assert.equal(await sendEvent(completed(appointment, { payment_status: "unpaid" })), 200);
  assert.equal(await sendEvent(completed(appointment), { type: "checkout.session.expired" }), 200);
  assert.equal(await sendEvent(completed(appointment, { metadata: {} })), 200);
  const elsewhere = { appointmentId: new Types.ObjectId().toString(), customerId: customer.id.toString() };
  assert.equal(await sendEvent(completed(appointment, { metadata: elsewhere })), 200);
  assert.equal((await reload(appointment._id)).paymentStatus, "unpaid");
});

test("a failed payment is saved as Failed, and never replaces a paid one", async () => {
  const appointment = await book();
  const session = completed(appointment, { payment_status: "unpaid" });
  const failed = { type: "checkout.session.async_payment_failed" };
  assert.equal(await sendEvent(session, failed), 200);
  assert.equal((await reload(appointment._id)).paymentStatus, "unpaid");
  assert.equal((await Transaction.findOne({ stripeSessionId: session.id }).lean())?.status, "failed");

  const paid = completed(appointment);
  await sendEvent(paid);
  await sendEvent(paid, failed);
  assert.equal((await Transaction.findOne({ stripeSessionId: paid.id }).lean())?.status, "paid");
  assert.equal((await reload(appointment._id)).paymentStatus, "paid");
});

test("when saving fails, Stripe gets an error and the next try works", async () => {
  const appointment = await book();
  const session = completed(appointment);
  mock.method(console, "error", () => {});
  const broken = mock.method(Transaction, "updateOne", (async () => {
    throw new Error("The database is away.");
  }) as never);
  assert.equal(await sendEvent(session), 500);
  assert.equal((await reload(appointment._id)).paymentStatus, "unpaid");
  broken.mock.restore();

  assert.equal(await sendEvent(session), 200);
  assert.equal((await reload(appointment._id)).paymentStatus, "paid");
});

// ---- The success page ----

test("the success page reads the status, and only for the customer who paid", async () => {
  const appointment = await book({ checkoutSessionId: newSessionId() });
  const path = `/appointments/checkout/${appointment.checkoutSessionId}`;
  const before = await request(path, { token: customer.token });
  assert.equal(before.status, 200);
  assert.equal(before.body.paymentStatus, "unpaid");
  assert.equal((await request(path, { token: other.token })).status, 404);
  assert.equal((await request(path)).status, 401);
  assert.equal((await request("/appointments/checkout/cs_test_nope", { token: customer.token })).status, 404);
});

test("no route changes a payment by hand", async () => {
  const appointment = await book();
  for (const token of [customer.token, admin.token]) {
    for (const path of [`/appointments/${appointment.id}`, `/admin/appointments/${appointment.id}`]) {
      const body = { paymentStatus: "paid" };
      const { status } = await request(path, { method: "PATCH", token, body });
      assert.ok(status === 403 || status === 404, `${path} gave ${status}`);
    }
  }
  assert.equal((await reload(appointment._id)).paymentStatus, "unpaid");
});
