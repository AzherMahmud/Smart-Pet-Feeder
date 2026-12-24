#pragma once
#include <Arduino.h>

const char PORTAL_PAGE[] PROGMEM = R"html(<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pet Feeder setup</title>
<style>
:root{--bg:#f4f6f3;--card:#fff;--ink:#17211b;--soft:#5b6b61;--line:#cfd8d1;--main:#1f7a4d;--bad:#b3261e;--badbg:#fdeceb;--okbg:#e5f4ea}
@media(prefers-color-scheme:dark){:root{--bg:#101512;--card:#1a211d;--ink:#eaf1ec;--soft:#a3b3a9;--line:#37433b;--main:#4cb782;--bad:#ff9d94;--badbg:#3a1b19;--okbg:#17352a}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.45 system-ui,sans-serif}
main{max-width:440px;margin:0 auto;padding:24px 16px 40px}
h1{font-size:24px;margin:0 0 4px}p{margin:0 0 20px;color:var(--soft)}
form{background:var(--card);border-radius:16px;padding:20px 16px}
label{display:block;font-weight:600;margin-bottom:16px}
small{display:block;font-weight:400;color:var(--soft);margin-top:4px}
input{width:100%;margin-top:6px;padding:12px;font:inherit;color:inherit;background:transparent;border:1px solid var(--line);border-radius:10px}
input:focus{outline:2px solid var(--main);border-color:transparent}
.show{display:flex;align-items:center;gap:8px;font-weight:400;margin-top:-6px}.show input{width:20px;height:20px;margin:0}
button{width:100%;min-height:50px;font:inherit;font-weight:700;border:0;border-radius:12px;background:var(--main);color:var(--bg)}
button:disabled{opacity:.5}
#msg{display:none;border-radius:12px;padding:14px;margin:0 0 16px;color:var(--ink);background:var(--okbg)}
#msg.bad{background:var(--badbg);color:var(--bad)}
</style></head><body><main>
<h1>Pet Feeder setup</h1><p>Connect your feeder to your home Wi-Fi.</p>
<div id="msg" role="status"></div>
<form id="f">
<label>Wi-Fi name<input name="ssid" list="nets" required maxlength="32" autocapitalize="none" autocorrect="off"><small>2.4 GHz networks only.</small></label><datalist id="nets"></datalist>
<label>Wi-Fi password<input name="password" type="password" maxlength="63" autocomplete="off"></label>
<label class="show"><input type="checkbox" id="eye">Show password</label>
<label>Device name<input name="name" required maxlength="40"><small>The name set in the app replaces this one.</small></label>
<label>Secret key<input name="key" autocapitalize="characters" autocorrect="off" autocomplete="off" placeholder="PF-"><small id="keyhint">In the app: Add feeder, then copy the key.</small></label>
<label>Server address<input name="server" required autocapitalize="none" autocorrect="off" placeholder="https://"><small>Shown in the app next to the key.</small></label>
<button id="b">Save and connect</button>
</form></main>
<script>
const f=document.getElementById('f'),b=document.getElementById('b'),m=document.getElementById('msg');
const say=(t,bad)=>{m.textContent=t;m.className=bad?'bad':'';m.style.display='block';scrollTo(0,0)};
document.getElementById('eye').onchange=e=>f.password.type=e.target.checked?'text':'password';
async function info(first){try{const d=await(await fetch('/info')).json();
 if(first){for(const k of['ssid','server'])f.elements[k].value=d[k];f.elements.name.value=d.name;
  if(d.ssid)f.password.placeholder='Leave empty to keep the saved one';
  if(d.hasKey)document.getElementById('keyhint').textContent='Leave empty to keep the saved key.'}
 const l=document.getElementById('nets');l.textContent='';for(const n of new Set(d.networks)){const o=document.createElement('option');o.value=n;l.append(o)}
}catch(e){}}
info(true);setTimeout(info,5000);
const text={wifi:'Connecting to your Wi-Fi…',server:'Wi-Fi connected. Contacting the server…',
 done:'All set. Your feeder is online. You can go back to the app.',
 wifi_failed:'Could not join that Wi-Fi network. Check the name and password.',
 server_failed:'Wi-Fi works, but the server did not answer. Check the server address.',
 key_refused:'The server refused this key. Create a new key in the app and paste it here.'};
let lost=0;
async function poll(){try{const s=(await(await fetch('/status')).json()).step;lost=0;
  const bad=/failed|refused/.test(s);if(text[s])say(text[s],bad);
  if(bad){b.disabled=false;return}if(s==='done')return;
 }catch(e){if(++lost>4)say('Your phone left the feeder network, which is normal while it connects. The result is on the feeder screen.')}
 setTimeout(poll,1500)}
f.onsubmit=async e=>{e.preventDefault();b.disabled=true;say('Saving…');
 try{const r=await fetch('/save',{method:'POST',body:new URLSearchParams(new FormData(f))});const d=await r.json();
  if(d.error){say(d.error,true);b.disabled=false}else poll()}
 catch(e){say('Could not reach the feeder. Are you still on its Wi-Fi?',true);b.disabled=false}};
</script></body></html>)html";
