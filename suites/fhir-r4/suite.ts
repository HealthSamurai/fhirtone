// The suite object of FHIR R4: the SDK's REST helpers on ctx.fns — get, post, put, patch, delete and their
// match* forms — so every test shows its request as it goes over the wire.
import { defineFns, rest } from "fhirtone";

export const suite = defineFns({ ...rest });
