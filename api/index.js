// The site's one Vercel Function: vercel.json sends every /api/... address here.
import { createApp } from "../server/app.js";
import { connect } from "../server/db.js";

let app;

export default {
  fetch(request) {
    app ??= createApp({ db: connect(process.env), env: process.env });
    return app(request);
  },
};
