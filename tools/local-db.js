// A real Postgres that runs inside Node (PGlite), for trying the site on this computer and for the tests.
import { PGlite } from "@electric-sql/pglite";
import { wrap } from "../server/db.js";

export function localDb(folder, db = new PGlite(folder)) {
  return wrap({
    query: (text, params) => db.query(text, params),
    script: text => db.exec(text),
    transaction: work => db.transaction(tx => work((text, params) => tx.query(text, params))),
  });
}
