import { redactHeaders } from '../http';

// Apply at the read boundary too: stores can contain data from older recorders.
const sensitive = /^(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|api[_-]?key|password|client_secret|access_token|refresh_token|token)$/i;
function text(s:string):string {
  return s.replace(/(https?:\/\/)[^\s/@]+@/gi,'$1[redacted]@')
    .replace(/([?&](?:access_token|refresh_token|token|password|api[_-]?key|client_secret)=)[^&#\s]*/gi,'$1***')
    .replace(/("(?:access_token|refresh_token|token|password|api[_-]?key|client_secret|authorization|cookie)"\s*:\s*")((?:[^"\\]|\\.)*)"/gi,'$1***"')
    .replace(/\b(Bearer|Basic) [A-Za-z0-9._~+\/=:-]+/gi,'$1 ***');
}
export function reportJson(data:unknown) {
  return JSON.stringify(data,(k,v)=>sensitive.test(k)?'***':(k==='reqHeaders'||k==='resHeaders')&&v?redactHeaders(v):typeof v==='string'?text(v):v);
}
