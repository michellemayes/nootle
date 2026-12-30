// The API routes the Nootle app uses to upload, replace and delete a sealed
// blob (a shared note or a connector), shared by /api/shares and /api/connectors.

import { overLimit, reportSignal, type Limit } from "@/lib/abuse";
import { claimUpload, quotaRefused } from "@/lib/quota";
import { mayChange, parseSealed, type Sealed, type SealedStore } from "@/lib/shares";

const sizeOf = ({ iv, ciphertext }: Sealed) => iv.length + ciphertext.length;

type Context = { params: Promise<{ id: string }> };

const BAD_BODY = { error: "Expected { iv, ciphertext }" };
const BAD_EXTRAS = { error: "Expected ref to be a referral code and branding a boolean" };
const notFound = () => Response.json({ error: "Not found" }, { status: 404 });

async function readBody<Extras extends object>(request: Request, store: SealedStore<Extras>) {
  const body = await request.json().catch(() => null);
  const sealed = parseSealed(body);
  if (!sealed) return Response.json(BAD_BODY, { status: 400 });
  const extras = store.parseExtras(body);
  if (!extras) return Response.json(BAD_EXTRAS, { status: 400 });
  return { sealed, extras };
}

/** POST: stores a new blob and returns `{ id, token }`. Anyone can call it, so `limit` caps how often. */
export const createRoute = <Extras extends object>(store: SealedStore<Extras>, limit: Limit) =>
  async function POST(request: Request) {
    const refused = overLimit(request, limit);
    if (refused) return refused;
    const body = await readBody(request, store);
    if (body instanceof Response) return body;
    if (!(await claimUpload(sizeOf(body.sealed)))) return quotaRefused();
    return Response.json(await store.create(body.sealed, body.extras), { status: 201 });
  };

/** PUT replaces the blob, keeping its id; DELETE removes it. Both need its token. */
export function changeRoutes<Extras extends object>(store: SealedStore<Extras>) {
  async function authorized(request: Request, { params }: Context) {
    const { id } = await params;
    const found = await store.readVersioned(id);
    if (!found) return notFound();
    if (!mayChange(found.value, request)) {
      reportSignal("share-forbidden");
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }
    return { id, stored: found.value, version: found.version };
  }

  return {
    async PUT(request: Request, context: Context) {
      const found = await authorized(request, context);
      if (found instanceof Response) return found;
      const body = await readBody(request, store);
      if (body instanceof Response) return body;
      if (!(await claimUpload(sizeOf(body.sealed)))) return quotaRefused();
      if (!(await store.write(found.id, found.stored, found.version, body.sealed, body.extras))) {
        return Response.json({ error: "It changed or was deleted meanwhile" }, { status: 409 });
      }
      return new Response(null, { status: 204 });
    },
    async DELETE(request: Request, context: Context) {
      const found = await authorized(request, context);
      if (found instanceof Response) return found;
      await store.delete(found.id);
      return new Response(null, { status: 204 });
    },
  };
}
