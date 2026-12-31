# SalonBook server

The REST API for SalonBook, a salon appointment booking platform. It will handle services, appointments, users, payments and image uploads.

**Status:** project set up. Only the health check exists so far.

## Built with

Node.js, Express, TypeScript, MongoDB with Mongoose, JWT checks with jose, Stripe and ImgBB.

## Run it locally

You need Node.js 24 or newer and a MongoDB database.

1. Install the packages: `npm install`
2. Copy `.env.example` to `.env` and fill in `MONGODB_URI`
3. Start the server: `npm run dev`
4. Open http://localhost:4000/health

| Command | What it does |
|---|---|
| `npm run dev` | Starts the server and restarts it when files change |
| `npm run build` | Compiles to `dist` |
| `npm run start` | Runs the compiled version |
| `npm run typecheck` | Checks the types |

## Environment variables

`PORT`, `CLIENT_URL`, `MONGODB_URI`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `IMGBB_API_KEY`

Only `MONGODB_URI` is needed for now.

## Links

- Live API: to be added
- Client repository: to be added
