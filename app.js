/*
 * ใส่ URL ของ Apps Script Web App ที่ได้จาก Deploy > New deployment > Web app
 * ใช้ endpoint แบบ JSONP สำหรับตรวจสอบ และ form POST สำหรับสั่งบันทึก
 */
const GAS_WEB_APP_URL = "https://script.google.com/macros/s/AKfycbwUhes7MiJJ2-BCdgUbLeMtjYgdePVli8TECUowDY6--KotZIEpOaPyO9K2jm5ZDelkCQ/exec";
const $ = (id) => document.getElementById(id);
let currentUrl = "";
let currentInfo = null;

function validHttpUrl(value) {
  try { const u = new URL(value); return u.protocol === "https:" || u.protocol === "http:"; }
  catch (_) { return false; }
}
function setStatus(message, type="") {
  $("status").textContent = message;
  $("status").className = "status " + type;
}
function ensureConfigured() {
  if (!GAS_WEB_APP_URL.startsWith("https://script.google.com/macros/s/")) {
    setStatus("กรุณาตั้งค่า GAS_WEB_APP_URL ในไฟล์ app.js ก่อนใช้งาน", "error");
    return false;
  }
  return true;
}
// JSONP avoids browser CORS preflight for the read-only info action.
function jsonp(params) {
  return new Promise((resolve, reject) => {
    const callback = "md_cb_" + Date.now() + "_" + Math.floor(Math.random()*100000);
    const script = document.createElement("script");
    const timer = setTimeout(() => { cleanup(); reject(new Error("หมดเวลารอ Apps Script")); }, 45000);
    function cleanup(){ clearTimeout(timer); delete window[callback]; script.remove(); }
    window[callback] = data => { cleanup(); resolve(data); };
    script.onerror = () => { cleanup(); reject(new Error("เชื่อมต่อ Apps Script ไม่สำเร็จ ตรวจสอบ URL และสิทธิ์การ Deploy")); };
    const query = new URLSearchParams({...params, callback});
    script.src = GAS_WEB_APP_URL + "?" + query.toString();
    document.body.appendChild(script);
  });
}
// Submit a normal HTML form to the GAS web app. GAS stores the media in Drive,
// then its response page sends a postMessage to this page.
function postToGas(payload) {
  return new Promise((resolve, reject) => {
    const frameName = "md_frame_" + Date.now();
    const iframe = document.createElement("iframe");
    iframe.name = frameName; iframe.style.display = "none";
    const form = document.createElement("form");
    form.method = "POST"; form.action = GAS_WEB_APP_URL; form.target = frameName;
    form.style.display = "none";
    Object.entries(payload).forEach(([key,value]) => {
      const input = document.createElement("input");
      input.type = "hidden"; input.name = key; input.value = String(value ?? "");
      form.appendChild(input);
    });
    let done = false;
    const timer = setTimeout(() => finish(new Error("หมดเวลารอ Apps Script")), 180000);
    function finish(err, data){
      if(done) return; done=true; clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      form.remove(); iframe.remove();
      err ? reject(err) : resolve(data);
    }
    function onMessage(event){
      // The response is sent from the Apps Script HTML response. We only accept
      // the unique request token; never treat arbitrary messages as a result.
      if (!event.data || event.data.requestId !== payload.requestId) return;
      if (event.data.ok) finish(null,event.data);
      else finish(new Error(event.data.error || "บันทึกไม่สำเร็จ"));
    }
    window.addEventListener("message", onMessage);
    document.body.appendChild(iframe); document.body.appendChild(form); form.submit();
  });
}
$("pasteBtn").addEventListener("click", async () => {
  try { $("mediaUrl").value = await navigator.clipboard.readText(); }
  catch (_) { setStatus("ไม่สามารถอ่าน Clipboard ได้ กรุณาวางลิงก์เอง"); }
});
$("checkBtn").addEventListener("click", async () => {
  const url = $("mediaUrl").value.trim();
  if (!validHttpUrl(url)) return setStatus("กรุณาใส่ URL ที่ขึ้นต้นด้วย http:// หรือ https://","error");
  if (!ensureConfigured()) return;
  $("checkBtn").disabled = true; $("result").classList.add("hidden"); setStatus("กำลังตรวจสอบลิงก์…");
  try {
    const data = await jsonp({action:"info",url});
    if (!data.ok) throw new Error(data.error || "ลิงก์นี้ยังไม่รองรับ");
    currentUrl=url; currentInfo=data;
    $("mediaTitle").textContent=data.title || "สื่อที่พบ";
    $("mediaMeta").textContent=[data.source || "Direct URL",data.mimeType || "",data.size ? (Math.round(data.size/1024)+" KB") : ""].filter(Boolean).join(" · ");
    if (data.thumbnail) { $("thumb").src=data.thumbnail; $("thumb").classList.remove("hidden"); $("fileIcon").classList.add("hidden"); }
    else { $("thumb").classList.add("hidden"); $("fileIcon").classList.remove("hidden"); }
    $("result").classList.remove("hidden"); setStatus("ตรวจสอบสำเร็จ พร้อมบันทึกลง Drive","ok");
  } catch(e) { setStatus(e.message || "เกิดข้อผิดพลาด","error"); }
  finally { $("checkBtn").disabled=false; }
});
$("saveBtn").addEventListener("click", async () => {
  if (!currentUrl || !ensureConfigured()) return;
  const requestId = "req_" + Date.now() + "_" + Math.floor(Math.random()*1e6);
  $("saveBtn").disabled=true; setStatus("กำลังบันทึกไฟล์ลง Google Drive… กรุณารอสักครู่");
  try {
    const result = await postToGas({
      action:"save", requestId, url:currentUrl,
      mediaType:$("mediaType").value, quality:$("quality").value
    });
    setStatus("บันทึกสำเร็จ: " + (result.fileName || "ไฟล์ถูกบันทึกใน Drive"),"ok");
    if (result.fileUrl) {
      const link=document.createElement("a"); link.href=result.fileUrl; link.target="_blank"; link.rel="noopener";
      link.textContent="เปิดไฟล์ใน Google Drive"; link.style.display="block"; link.style.textAlign="center";
      link.style.color="#61e6bd"; link.style.fontSize="12px"; link.style.marginTop="10px";
      const old=$("result").querySelector(".drive-link"); if(old) old.remove();
      link.className="drive-link"; $("result").appendChild(link);
    }
  } catch(e) { setStatus(e.message || "บันทึกไม่สำเร็จ","error"); }
  finally { $("saveBtn").disabled=false; }
});