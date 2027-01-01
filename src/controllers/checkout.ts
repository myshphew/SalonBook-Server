import type { Request, RequestHandler } from "express";
import { env } from "../config/env.js";
import {
  askStripe,
  closeCheckout,
  CURRENCY,
  readCheckout,
  requireStripe,
  toCents,
} from "../config/stripe.js";
import { currentUser } from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";
import { Appointment, type AppointmentRecord } from "../models/appointment.js";
import type { ServiceRecord } from "../models/service.js";
import { User } from "../models/user.js";
import { appointmentNotFound, findAppointment, ownAppointment } from "./appointments.js";

type Payable = Omit<AppointmentRecord, "serviceId"> & {
  serviceId: Pick<ServiceRecord, "serviceName" | "image"> | null;
  checkoutSessionId?: string;
};

function checkPayable({ status, paymentStatus }: Pick<Payable, "status" | "paymentStatus">) {
  const reason =
    paymentStatus === "paid"
      ? "This appointment is already paid."
      : status === "pending"
        ? "You can pay once the salon has confirmed this appointment."
        : status === "cancelled"
          ? "This appointment was cancelled, so it can't be paid for."
          : undefined;
  if (reason) throw new HttpError(409, reason, undefined, "not_payable");
}

/** Returns the address of Stripe's payment page. An appointment never has two open at once. */
export const startCheckout: RequestHandler = async (req, res) => {
  requireStripe();
  const filter = ownAppointment(req);
  const appointment = await Appointment.findOne(filter)
    .select("+checkoutSessionId")
    .populate("serviceId", "serviceName image")
    .lean<Payable>();
  if (!appointment) throw appointmentNotFound();
  checkPayable(appointment);

  const previousId = appointment.checkoutSessionId;
  const previous = previousId ? await readCheckout(previousId) : undefined;
  if (previous?.status === "complete") {
    throw new HttpError(
      409,
      "Stripe already has this payment. It shows as Paid here in a moment, so don't pay again.",
      undefined,
      "processing",
    );
  }
  if (previous?.status === "open" && previous.url) {
    res.json({ url: previous.url });
    return;
  }

  const session = await createCheckout(req, appointment);

  // The admin may have cancelled it in the meantime, so check again while saving.
  const saved = await Appointment.updateOne(
    {
      ...filter,
      status: "confirmed",
      paymentStatus: "unpaid",
      // Two clicks at once get the same page from Stripe, so either may save it first.
      checkoutSessionId: { $in: [previousId ?? null, session.id] },
    },
    { $set: { checkoutSessionId: session.id } },
  );
  if (saved.matchedCount === 0) {
    await closeCheckout(session.id);
    throw new HttpError(409, "This appointment has just changed. Check it, then try again.");
  }
  res.status(201).json({ url: session.url });
};

/** 2027-01-02 becomes "Saturday 2 January 2027". */
const inWords = (date: string) =>
  new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeZone: "UTC" }).format(new Date(date));

async function createCheckout(req: Request, appointment: Payable) {
  const { _id, serviceId: service, servicePrice, appointmentDate, timeSlot } = appointment;
  const id = _id.toString();
  const customer = await User.findById(currentUser(req).id).select("email").lean();

  return askStripe("open a Checkout page", () =>
    requireStripe().checkout.sessions.create(
      {
        mode: "payment",
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: CURRENCY,
              // The price saved with the request. The browser never sends an amount.
              unit_amount: toCents(servicePrice),
              product_data: {
                name: service?.serviceName ?? "Salon appointment",
                description: `${inWords(appointmentDate)} at ${timeSlot}`,
                ...(service && { images: [service.image] }),
              },
            },
          },
        ],
        // Cards are paid at once. Slower methods would leave the appointment waiting for days.
        allowed_payment_method_types: ["card"],
        // Link would add bank payments and Klarna next to the card.
        wallet_options: { link: { display: "never" } },
        // Otherwise Stripe could show the price in another currency.
        adaptive_pricing: { enabled: false },
        customer_email: customer?.email,
        client_reference_id: id,
        metadata: { appointmentId: id, customerId: currentUser(req).id.toString() },
        success_url: `${env.CLIENT_URL}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${env.CLIENT_URL}/payment/cancel?appointment=${id}`,
      },
      // The same key gives the same page, so a double click can't open two.
      { idempotencyKey: `checkout-${id}-${appointment.checkoutSessionId ?? "first"}` },
    ),
  );
}

/** For the success page. Only reads what the webhook has saved. */
export const getAppointmentByCheckout: RequestHandler = async (req, res) => {
  const checkoutSessionId = String(req.params.sessionId);
  res.json(await findAppointment({ checkoutSessionId, customerId: currentUser(req).id }));
};
