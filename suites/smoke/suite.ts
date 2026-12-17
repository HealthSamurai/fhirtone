// The suite object of smoke: the SDK's REST helpers on ctx.fns (get, post, put, patch, delete).
import { defineFns, rest } from "fhirtone";

export const suite = defineFns({ ...rest });
