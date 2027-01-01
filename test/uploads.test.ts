import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createUser, request } from "./helpers.js";

const png = Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), Buffer.alloc(64)]);

function form(file: Buffer, name = "photo.png") {
  const body = new FormData();
  body.set("image", new Blob([new Uint8Array(file)], { type: "image/png" }), name);
  return body;
}

// Replace only the calls to ImgBB. Everything else goes through as normal.
let imgbb: () => Response = () => Response.json({ data: { url: "https://i.ibb.co/abc/photo.png" } });
const realFetch = globalThis.fetch;
mock.method(globalThis, "fetch", (input: string | URL | Request, init?: RequestInit) =>
  String(input).startsWith("https://api.imgbb.com/") ? Promise.resolve(imgbb()) : realFetch(input, init),
);

const customer = await createUser();
const upload = (body: unknown, token = customer.token) =>
  request("/uploads/profile", { method: "POST", token, body });

test("returns the address of an uploaded photo", async () => {
  const { status, body } = await upload(form(png));
  assert.equal(status, 201);
  assert.equal(body.url, "https://i.ibb.co/abc/photo.png");
});

test("refuses a text file renamed to .jpg", async () => {
  const { status, body } = await upload(form(Buffer.from("just some text"), "photo.jpg"));
  assert.equal(status, 400);
  assert.equal(body.field, "image");
});

test("refuses an SVG, because it can contain scripts", async () => {
  assert.equal((await upload(form(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")))).status, 400);
});

test("refuses a photo over 4 MB", async () => {
  const large = Buffer.concat([png, Buffer.alloc(4 * 1024 * 1024)]);
  assert.equal((await upload(form(large))).status, 413);
});

test("refuses a request with no photo", async () => {
  assert.equal((await upload(new FormData())).status, 400);
});

test("says so when ImgBB refuses the photo", async () => {
  imgbb = () => Response.json({ error: { message: "nope" } }, { status: 400 });
  assert.equal((await upload(form(png))).status, 502);
});
