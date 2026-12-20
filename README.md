# chat-lite-back-

Backend for Le Chat (Express + Socket.IO + PostgreSQL).

## Local run

1. Create a PostgreSQL database named `chat_lite` and set credentials in `.env`.
2. Copy `.env.example` to `.env` and set a long random `JWT_SECRET`.
3. Install and start:

```bash
npm install
npm start
```

The server applies `db/schema.sql` automatically and listens on `http://localhost:3000`.
The schema stores users and individual messages in normalized tables; public messages use a `NULL` room id and private messages use a canonical room id.

## Production deployment

The backend is configured for Railway via `railway.json`. Create a Railway PostgreSQL service, deploy this repository as a Node service, and provide `DATABASE_URL`, `JWT_SECRET`, `CLIENT_ORIGIN`, `CLIENT_APP_URL`, `PUBLIC_BASE_URL`, SMTP variables, and Cloudinary variables in Railway environment settings. Do not commit `.env`.

The frontend is configured for Vercel via `vercel.json`. Set `REACT_APP_API_URL` to the public Railway backend URL, for example `https://chat-lite-api.up.railway.app`.

Local disk uploads are not durable on hosted services; configure Cloudinary before production use.
