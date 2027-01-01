# SalonBook server

The REST API for SalonBook, a salon appointment booking platform. It looks after services, appointments, payments, customers and photo uploads. The website in the [client repository](https://github.com/myshphew/SalonBook-Client) is the only thing that calls it, apart from Stripe.

## Important features

- **Services:** search, category and duration filters, sorting and pages. Admins add, update, activate, deactivate and delete.
- **Appointments:** customers request a date and time. A unique database index makes sure that two people can't get the same one.
- **Payments:** Stripe Checkout in test mode. Only a webhook with a valid signature can mark an appointment as paid, and the same event arriving twice changes nothing.
- **Accounts and roles:** the website signs people in and sends a short-lived JWT. The server checks it, then reads the role and blocked status from the database on every request.
- **Blocking:** a blocked customer is signed out at once.
- **Photo uploads:** JPG, PNG or WebP up to 4 MB, checked by their content and stored on ImgBB.
- **Protection:** every body and query is checked with Zod. Appointment requests, checkout and uploads are limited per account, and every error has the same shape.

## Technology stack

| Part | Built with |
|---|---|
| Server | Node.js 24, Express 5, TypeScript |
| Database | MongoDB Atlas, Mongoose |
| Sign-in checks | jose, with the public keys from Better Auth |
| Payments | Stripe Checkout and webhooks |
| Photos | multer, ImgBB |
| Checks and limits | Zod, Helmet, CORS, express-rate-limit |
| Hosting | Vercel |

## Installation instructions

You need Node.js 24 or newer, a MongoDB database, and the [client](https://github.com/myshphew/SalonBook-Client) for signing in.

```bash
git clone https://github.com/myshphew/SalonBook-Server.git
cd SalonBook-Server
npm install
cp .env.example .env
```

Then fill in `.env`. Only `MONGODB_URI` is needed to start. Without the Stripe and ImgBB keys, payments and uploads answer with a clear message and everything else works.

## How to run the project locally

1. Start the server: `npm run dev`
2. Open http://localhost:4000/health. It should say `"database": "connected"`.
3. Add the sample services: `npm run seed`
4. Start the client, and sign up there with the account that should be the admin.
5. Make that account the admin: `npm run make-admin -- name@example.com`

To try payments on your own computer, send Stripe's events to the server with the [Stripe CLI](https://docs.stripe.com/stripe-cli), and put the secret that it prints in `STRIPE_WEBHOOK_SECRET`:

```bash
stripe listen --forward-to localhost:4000/webhooks/stripe
```

| Command | What it does |
|---|---|
| `npm run dev` | Starts the server and restarts it when files change |
| `npm run build` | Compiles to `dist` |
| `npm run start` | Runs the compiled version |
| `npm run typecheck` | Checks the types |
| `npm run test` | Tests the real app against a separate `salonbook-test` database |
| `npm run seed` | Adds the sample services, if there are no services yet |
| `npm run make-admin -- <email>` | Makes an existing account the admin |

## Required environment variables

| Name | What it's for |
|---|---|
| `PORT` | Where the server listens on your computer |
| `CLIENT_URL` | The website's address, for CORS and for checking tokens |
| `MONGODB_URI` | The database, the same one as the client |
| `STRIPE_SECRET_KEY` | Stripe's test secret key |
| `STRIPE_WEBHOOK_SECRET` | Checks that an event really comes from Stripe |
| `IMGBB_API_KEY` | Photo uploads |

## API routes

| Route | Who | What it does |
|---|---|---|
| `GET /health` | Everyone | Says whether the database is reachable |
| `GET /services`, `GET /services/categories` | Everyone | Active services, and the number in each category |
| `GET /services/:id` | Signed in | One service |
| `POST /services`, `PATCH /services/:id`, `DELETE /services/:id` | Admin | Changes services |
| `GET /admin/services` | Admin | Every service, including inactive ones |
| `GET /appointments/slots` | Customer | Times on a date, and which are booked |
| `GET /appointments`, `GET /appointments/:id` | Customer | Their own appointments |
| `POST /appointments` | Customer | Requests an appointment |
| `PATCH /appointments/:id/cancel` | Customer | Cancels their own pending request |
| `POST /appointments/:id/checkout` | Customer | Opens Stripe Checkout for a confirmed appointment |
| `GET /appointments/checkout/:sessionId` | Customer | The appointment behind a payment, for the success page |
| `GET /admin/appointments` | Admin | Everybody's appointments |
| `PATCH /admin/appointments/:id/confirm`, `PATCH /admin/appointments/:id/cancel` | Admin | Confirms or cancels |
| `GET /admin/users`, `GET /admin/users/:id` | Admin | Registered customers |
| `PATCH /admin/users/:id/block` | Admin | Blocks or unblocks a customer |
| `GET /admin/transactions` | Admin | Payments, read only |
| `GET /stats/customer`, `GET /stats/admin` | That role | The totals on the overview pages |
| `POST /uploads/profile` | Signed in | Uploads a profile photo |
| `POST /uploads/service` | Admin | Uploads a service photo |
| `POST /webhooks/stripe` | Stripe | Receives payment events |

Errors always look like this: `{ "message": "…", "field": "…", "code": "…" }`. The last two are there only when they help.

## Live website link

- Website: https://salonbook-myshphew.vercel.app
- API: https://salonbook-server-myshphew.vercel.app

## Client and server repository links

- Client: https://github.com/myshphew/SalonBook-Client
- Server: https://github.com/myshphew/SalonBook-Server
