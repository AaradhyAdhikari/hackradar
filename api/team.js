// The website's team server (a Vercel Function). See ../teams.mjs.
import { respond, storeFromEnv } from '../teams.mjs';

export const GET = (request) => respond(request, storeFromEnv());
export const POST = (request) => respond(request, storeFromEnv());
