// 보테가 근무 스케줄: 관리자(aud 없음) 또는 직원(aud: 'staff') 휴대폰으로 웹 푸시 알림 보내기
// DB(pg_net)만 부를 수 있도록 vault의 비밀값(x-sch-secret)을 확인해요.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
let cfg: { secret: string; vapid_public: string; vapid_private: string } | null = null;

function same(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method", { status: 405 });
  if (!cfg) {
    const r = await sb.rpc("sch_push_config");
    if (r.error || !r.data?.secret) return new Response("config", { status: 500 });
    cfg = r.data;
    webpush.setVapidDetails("mailto:hotel_museo@naver.com", cfg!.vapid_public, cfg!.vapid_private);
  }
  if (!same(req.headers.get("x-sch-secret") ?? "", cfg!.secret)) return new Response("no", { status: 401 });
  let msg: { title?: string; body?: string; url?: string; tag?: string; aud?: string } = {};
  try { msg = await req.json(); } catch { return new Response("bad", { status: 400 }); }
  const staff = msg.aud === "staff";
  const table = staff ? "sch_staff_push" : "sch_push_subs";
  const payload = JSON.stringify({
    title: String(msg.title ?? "보테가 근무").slice(0, 80),
    body: String(msg.body ?? "").slice(0, 220),
    url: staff ? "index.html" : /^admin\.html(#[a-z]+)?$/.test(String(msg.url ?? "")) ? msg.url : "admin.html",
    tag: String(msg.tag ?? "sch").slice(0, 60),
  });
  const { data: subs } = await sb.from(table).select("endpoint,p256dh,auth");
  let sent = 0, gone = 0;
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400, urgency: "high" });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number })?.statusCode;
      if (code === 404 || code === 410) { await sb.from(table).delete().eq("endpoint", s.endpoint); gone++; }
      else console.error("push fail", code);
    }
  }));
  return Response.json({ sent, gone });
});

