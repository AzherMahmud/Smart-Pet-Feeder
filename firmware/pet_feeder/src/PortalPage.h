#pragma once
#include <Arduino.h>

const char PORTAL_PAGE[] PROGMEM = R"html(<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pet Feeder setup</title>
<style>
:root{--bg:#f4f6f3;--card:#fff;--ink:#17211b;--soft:#5b6b61;--line:#cfd8d1;--main:#1f7a4d;--sel:#e5f4ea;--bad:#b3261e;--badbg:#fdeceb}
@media(prefers-color-scheme:dark){:root{--bg:#101512;--card:#1a211d;--ink:#eaf1ec;--soft:#a3b3a9;--line:#37433b;--main:#4cb782;--sel:#17352a;--bad:#ff9d94;--badbg:#3a1b19}}
*{box-sizing:border-box}[hidden]{display:none!important}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.45 system-ui,sans-serif}
main{max-width:440px;margin:0 auto;padding:24px 16px 40px}
h1{font-size:24px;margin:0 0 4px}h2{font-size:17px;margin:0}p{margin:0 0 20px;color:var(--soft)}
section{background:var(--card);border-radius:16px;padding:16px;margin-bottom:12px}
.head{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}
button{font:inherit;color:inherit;cursor:pointer;border:0;background:none}
.link{color:var(--main);font-weight:600;padding:10px 0}
.net{display:flex;align-items:center;gap:12px;width:100%;min-height:50px;padding:8px 10px;border-radius:10px;text-align:left}
.net+.net{margin-top:2px}.net span{flex:1;overflow-wrap:anywhere}.net small{color:var(--soft)}
.net[aria-pressed=true]{background:var(--sel);font-weight:700}
.bars{display:flex;align-items:flex-end;gap:2px;height:16px}.bars i{width:4px;background:var(--line);border-radius:1px}.bars i.on{background:var(--main)}
label{display:block;font-weight:600;margin-top:12px}label small{display:block;font-weight:400;color:var(--soft);margin-top:4px}
input{width:100%;margin-top:6px;padding:12px;font:inherit;color:inherit;background:transparent;border:1px solid var(--line);border-radius:10px}
input:focus,button:focus-visible{outline:2px solid var(--main)}
.show{display:flex;align-items:center;gap:8px;font-weight:400}.show input{width:20px;height:20px;margin:0}
#b{width:100%;min-height:52px;font-weight:700;border-radius:12px;background:var(--main);color:var(--bg)}#b:disabled{opacity:.5}
#msg{border-radius:12px;padding:14px;margin-bottom:12px;background:var(--sel)}#msg.bad{background:var(--badbg);color:var(--bad)}
.step{display:flex;gap:12px;align-items:center;min-height:44px;color:var(--soft)}
.step b{width:26px;height:26px;border-radius:50%;border:2px solid var(--line);display:grid;place-items:center;font-size:14px;flex:none}
.step.now{color:var(--ink);font-weight:600}.step.now b{border-color:var(--main);border-right-color:transparent;animation:t 1s linear infinite}
.step.ok{color:var(--ink)}.step.ok b{background:var(--main);border-color:var(--main);color:var(--bg)}
.step.no{color:var(--bad);font-weight:600}.step.no b{border-color:var(--bad)}
@keyframes t{to{transform:rotate(1turn)}}
</style></head><body><main>
<h1>Pet Feeder setup</h1><p>Connect your feeder to your Wi-Fi and to the app.</p>
<div id="msg" role="status" hidden></div>
<section id="steps" hidden><div class="step"><b></b><span>Connect to Wi-Fi</span></div><div class="step"><b></b><span>Find the app server and check the key</span></div><div class="step"><b></b><span>Start the feeder</span></div></section>
<form id="f">
<section><div class="head"><h2>1. Choose your Wi-Fi</h2><button type="button" class="link" id="re">Refresh</button></div>
<div id="nets"></div>
<button type="button" class="link" id="other">Enter another name</button>
<label id="nameBox" hidden>Wi-Fi name<input name="ssid" maxlength="32" autocapitalize="none" autocorrect="off"></label>
<label id="passBox">Wi-Fi password<input name="password" type="password" maxlength="63" autocomplete="off"></label>
<label class="show"><input type="checkbox" id="eye">Show password</label></section>
<section><h2>2. Secret key from the app</h2>
<label>Secret key<input name="key" autocapitalize="characters" autocorrect="off" autocomplete="off" placeholder="PF-"><small id="keyhint">In the app: Add feeder, then copy the key.</small></label></section>
<button id="b">Check and connect</button>
</form></main>
<script>
const $=i=>document.getElementById(i),f=$('f'),b=$('b'),E=f.elements;
let saved='',hasKey=false,open=new Set(),typed=false;
const say=(t,bad)=>{const m=$('msg');m.textContent=t;m.className=bad?'bad':'';m.hidden=!t;if(t)scrollTo(0,0)};
const pick=n=>{E.ssid.value=n;document.querySelectorAll('.net').forEach(x=>x.setAttribute('aria-pressed',x.dataset.n===n));
 E.password.placeholder=n===saved&&n?'Leave empty to keep the saved one':open.has(n)?'No password needed':''};
$('eye').onchange=e=>E.password.type=e.target.checked?'text':'password';
$('other').onclick=()=>{typed=true;$('nameBox').hidden=false;pick('');E.ssid.focus()};
E.ssid.oninput=()=>pick(E.ssid.value);
function draw(list){const box=$('nets');box.textContent='';open=new Set(list.filter(n=>!n.lock).map(n=>n.name));
 for(const n of list){const r=document.createElement('button');r.type='button';r.className='net';r.dataset.n=n.name;
  const s=document.createElement('span');s.textContent=n.name;const k=document.createElement('small');k.textContent=n.lock?'Password':'Open';
  const g=document.createElement('div');g.className='bars';const v=n.rssi>-55?4:n.rssi>-67?3:n.rssi>-78?2:1;
  for(let i=1;i<5;i++){const x=document.createElement('i');x.style.height=i*4+'px';if(i<=v)x.className='on';g.append(x)}
  r.append(s,k,g);r.onclick=()=>{typed=false;$('nameBox').hidden=true;pick(n.name);if(n.lock)E.password.focus()};box.append(r)}
 if(!list.length){const e=document.createElement('p');e.textContent='No Wi-Fi found yet. Tap Refresh.';e.style.margin='8px 0';box.append(e)}
 pick(E.ssid.value)}
async function info(tries){try{const d=await(await fetch('/info')).json();
  if(!saved&&d.ssid){saved=d.ssid;if(!E.ssid.value&&!typed)E.ssid.value=saved}
  hasKey=d.hasKey;if(hasKey)$('keyhint').textContent='Leave empty to keep the saved key.';
  if(d.scanning&&tries){if(!$('nets').children.length)$('nets').textContent='Searching for Wi-Fi…';return setTimeout(()=>info(tries-1),1500)}
  draw(d.networks)}catch(e){if(tries)setTimeout(()=>info(tries-1),1500);else say('Could not reach the feeder. Are you still on its Wi-Fi?',true)}
 $('re').disabled=false;$('re').textContent='Refresh'}
$('re').onclick=async()=>{$('re').disabled=true;$('re').textContent='Searching…';try{await fetch('/scan',{method:'POST'})}catch(e){}setTimeout(()=>info(8),1500)};
info(10);
const text={wifi_failed:'Could not join that Wi-Fi. Check the password. The Wi-Fi must be 2.4 GHz.',
 server_failed:'Wi-Fi works, but the app server has not answered yet. The feeder keeps trying.',
 key_refused:'The app did not accept this key. Create a new key in the app and paste it here.',
 done:'All set. Your feeder is online and starts working now. Its setup Wi-Fi closes by itself. Go back to the app.'};
const at={wifi:[0],wifi_failed:[0,1],server:[1],server_failed:[1,1],key_refused:[1,1],done:[3]};
function steps(s){const p=at[s];if(!p)return;$('steps').hidden=false;[...$('steps').children].forEach((e,i)=>{const ok=i<p[0],now=i===p[0];
  e.className='step'+(ok?' ok':now?(p[1]?' no':' now'):'');e.firstChild.textContent=ok?'✓':now&&p[1]?'!':''})}
let lost=0,run=0;
async function poll(id){if(id!==run)return;try{const s=(await(await fetch('/status')).json()).step;if(id!==run)return;lost=0;steps(s);
  const bad=/failed|refused/.test(s);say(text[s]||'',bad);if(s==='done')return;
  if(bad){f.hidden=false;b.disabled=false;if(s!=='server_failed')return}
 }catch(e){if(++lost===4)say('Your phone left the feeder Wi-Fi for a moment. Join it again to see the result, or look at the feeder screen.')}
 setTimeout(()=>poll(id),1500)}
f.onsubmit=async e=>{e.preventDefault();const n=E.ssid.value,w=E.password.value;
 if(!n)return say('Choose your Wi-Fi first.',true);
 if(!w&&n!==saved&&!open.has(n))return say('Enter the Wi-Fi password.',true);
 if(!E.key.value.trim()&&!hasKey)return say('Paste the secret key from the app.',true);
 b.disabled=true;say('');
 try{const r=await fetch('/save',{method:'POST',body:new URLSearchParams(new FormData(f))});const d=await r.json();
  if(d.error){say(d.error,true);b.disabled=false}else{f.hidden=true;steps('wifi');scrollTo(0,0);lost=0;poll(++run)}}
 catch(e){say('Could not reach the feeder. Are you still on its Wi-Fi?',true);b.disabled=false}};
</script></body></html>)html";
