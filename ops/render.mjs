export default {async fetch(request,env){
 const u=new URL(request.url);
 if(u.origin!=="https://render.ryneinvite.my.id" || request.method!=="GET" || !/^\/api\/(rt\/|pub\/|render\/(theme|inv)\/)/.test(u.pathname) || /%2f|%5c|%25/i.test(u.pathname)) return new Response("Not found",{status:404});
 const headers=new Headers();
 for(const k of ["accept","range","if-none-match","if-modified-since"]) if(request.headers.has(k))headers.set(k,request.headers.get(k));
 const r=await env.APP.fetch(new Request(u.href,{headers,redirect:"manual"}));
 if(r.status>=300&&r.status<400&&r.status!==304)return new Response(null,{status:403});
 const out=new Response(r.body,r);out.headers.delete("set-cookie");out.headers.set("X-Content-Type-Options","nosniff");return out;
}}