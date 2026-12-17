#!/usr/bin/env python3
"""Patch Dogeminer 2 bundle: Mystery Box auto-open upgrade + open-multiple.
Idempotent: refuses to run twice. Run from repo root."""
import pathlib, sys
p = pathlib.Path("public/assets/play-HLhH8Fj5.js")
s = p.read_text()
if "DM2OpenMultiple" in s:
    sys.exit("already patched")
def rep(old, new, count=1):
    global s
    assert s.count(old) >= count, f"not found: {old[:120]}"
    s = s.replace(old, new, count)

# 1) player defaults
rep("autoequip:!1,autopickup:!1,", "autoequip:!1,autopickup:!1,mbautoopen:!1,mbautoequip:!0,")

# 2) settings toggle (timeline 3+, beside story/news toggles)
rep('k=new dogeminer.ui.CheckButton(e=>{dogeminer.player.news=e,nB(!0,!0,!0)},"Enable News <equip>new</equip>",dogeminer.player.news))',
    'k=new dogeminer.ui.CheckButton(e=>{dogeminer.player.news=e,nB(!0,!0,!0)},"Enable News <equip>new</equip>",dogeminer.player.news),'
    'dogeminer.tempRef_mbequip=new dogeminer.ui.CheckButton(e=>{dogeminer.player.mbautoequip=e,nB(!0,!0,!0)},'
    '"Auto-Equip Mystery Pickaxes <equip>new</equip>",dogeminer.player.mbautoequip!==!1))')

# 3) popup buttons: openable state gets buy-auto-open; cooldown state gets
#    open-multiple + buy-auto-open beside OPEN FOR 1 DIAMOND
rep('o.buttons=[Nx(42,"OPEN NOW",()=>{})])',
    'o.buttons=[Nx(42,"OPEN NOW",()=>{})],$n.timeline>=3&&!$n.mbautoopen&&o.buttons.push(DM2ABtn()))')
rep('o.buttons=[DM2B(),zx()]);',
    'o.buttons=[DM2B()],$n.timeline>=3&&o.buttons.push(DM2MBtn()),$n.timeline>=3&&!$n.mbautoopen&&o.buttons.push(DM2ABtn()),o.buttons.push(zx()));')

# 4) auto-open trigger when the 3-minute timer runs out
rep('function cx(){void 0!==fx&&fx.isOpen()&&(fx.closePopup(),setTimeout(()=>{Tx()},200))}',
    'function cx(){if($n.mbautoopen&&$n.timeline>=3&&!(void 0!==fx&&fx.isOpen())){DM2Auto();return}'
    'void 0!==fx&&fx.isOpen()&&(fx.closePopup(),setTimeout(()=>{Tx()},200))}')

# 5) new functions, inserted after DM2D
anchor = 'setTimeout(function(){$b=!1,Jb=!0,Tx()},400)}function Wx()'
assert anchor in s
new_fns = r'''setTimeout(function(){$b=!1,Jb=!0,Tx()},400)}
/* --- Cayden lootbox mods 2026-12-16: auto-open upgrade + open multiple --- */
function DM2ABtn(){return Nx(46,"BUY AUTO-OPEN: 100 DIAMONDS",DM2BuyAuto)}
function DM2MBtn(){return Nx(47,"OPEN MULTIPLE",DM2OpenMultiple)}
function DM2BuyAuto(){
  if($n.mbautoopen)return;
  if($n.diamonds<100){void 0!==fx&&fx.isOpen()&&fx.closePopup();
    uu({id:"mbnoauto",title:"NOT ENOUGH DIAMONDS",info:"Auto-Open costs 100 diamonds",
    details:"The <blue>MYSTERY BOX</blue> auto-open upgrade costs <green>100 diamonds</green>. You have <green>"+$n.diamonds+"</green>.",
    type:"info",onClick:function(){}});return}
  f$(100);$n.mbautoopen=!0;if(void 0===$n.mbautoequip)$n.mbautoequip=!0;
  nB(!0,!1,!0);void 0!==fx&&fx.isOpen()&&fx.closePopup();
  uu({id:"mbautobought",title:"AUTO-OPEN UNLOCKED!",info:"The Mystery Box now opens itself",
  details:"Every time the <blue>MYSTERY BOX</blue> timer runs out it will open on its own, right under the box icon. "+
  "Pickaxes auto-equip unless you turn that off in Settings.",
  type:"info",onClick:function(){if(0===$n.mb)DM2Auto()}});
}
/* Generate+bank ONE box worth of items, exactly like Ex() counting:
   2X on the 10th open (mbnum==10) or after an ad (mbad==1), second item
   forced to fortune if the first is a pickaxe. Each item is pushed into
   the inventory BEFORE the next is generated, so a new pickaxe's click
   stat is always rolled against a max that includes every pickaxe from
   earlier in the same batch -- stats keep climbing through a multi-open. */
function DM2GenBanked(forceFortune){
  var it=Ix(forceFortune);
  if("pickaxe"===it[1]){$n.pickaxes.push(it[3]);try{zY()}catch(e){}}
  else $n.fortunes.push(it[3]);
  if($n.new){if("pickaxe"===it[1])$n.new.pickaxes=($n.new.pickaxes||0)+1;
    else $n.new.fortunes=($n.new.fortunes||0)+1;try{xb()}catch(e){}}
  return it;
}
function DM2OpenOnce(){
  var adDouble=1===$n.mbad, items=[];
  var first=DM2GenBanked(!1);items.push(first);
  if(10===$n.mbnum||adDouble)items.push(DM2GenBanked("pickaxe"===first[1]));
  $n.mbad=0;
  if(!(adDouble&&10===$n.mbnum))$n.mbnum++;
  $n.mbtot++;$n.mb=18e4;
  if($n.mbnum>10){$n.mbnum=0;$n.mb=18e4}
  return items;
}
function DM2ClickOf(it){var st=it[3]&&it[3][1]||[];for(var i=0;i<st.length;i++)if("click"===st[i][0])return st[i][1];return 0}
function DM2EquipBest(items){
  if($n.mbautoequip===!1)return;
  var best=null,bestClick=-1;
  for(var i=0;i<items.length;i++)if("pickaxe"===items[i][1]){
    var c=DM2ClickOf(items[i]);if(c>bestClick){bestClick=c;best=items[i]}}
  if(best){var idx=$n.pickaxes.indexOf(best[3]);
    if(idx>=0){try{Bw(idx);zY()}catch(e){}}}
}
function DM2AfterOpen(){
  Yb=!1;try{dogeminer.helperfunctions.setPersec(!0)}catch(e){}
  try{dogeminer.shop&&dogeminer.shop.updateAllHelpers&&dogeminer.shop.updateAllHelpers()}catch(e){}
  try{dogeminer.upgrades&&dogeminer.upgrades.refreshDpsPreviews&&dogeminer.upgrades.refreshDpsPreviews()}catch(e){}
  try{ex();px()}catch(e){}
  nB(!0,!1,!0);
}
var DM2AutoBusy=!1;
function DM2Auto(){
  if(DM2AutoBusy||!$n.mbautoopen||$n.timeline<3||!$n.mbfound)return;
  if($n.mb>0)return;
  if(void 0!==fx&&fx.isOpen())return;
  DM2AutoBusy=!0;
  try{
    var items=DM2OpenOnce();
    DM2EquipBest(items);
    DM2AfterOpen();
    try{dogeminer.sound.play("pickaxe"===items[0][1]?"receive_pickaxe":"select2",.25)}catch(e){}
    /* small visual underneath the box icon */
    if(void 0!==Ab&&!Ab.destroyed){
      for(var i=0;i<items.length;i++)(function(it,delay){
        setTimeout(function(){
          if(void 0===Ab||Ab.destroyed)return;
          var spr=it[2];
          if(!spr||spr.destroyed)return;
          if(spr.myTooltip)spr.myTooltip.visible=!1;
          spr.scale.set(.26,.26);spr.alpha=0;
          spr.position.x=-26;spr.position.y=52;
          Ab.addChild(spr);
          var t0=performance.now();
          (function anim(){
            if(spr.destroyed)return;
            var k=(performance.now()-t0)/2600;
            if(k>=1){try{spr.destroy({children:!0})}catch(e){}return}
            spr.alpha=k<.15?k/.15:(k>.8?(1-k)/.2:1);
            spr.position.y=52-14*Math.min(1,k*2);
            requestAnimationFrame(anim);
          })();
        },delay);
      })(items[i],i*450);
    }else{
      for(var j=0;j<items.length;j++)try{items[j][2].destroy({children:!0})}catch(e){}
    }
  }finally{DM2AutoBusy=!1}
}
function DM2Overlay(html){
  var wrap=document.createElement("div");
  wrap.setAttribute("style","position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:99999;display:flex;align-items:center;justify-content:center;font-family:sans-serif;padding:12px;box-sizing:border-box;");
  wrap.innerHTML=html;document.body.appendChild(wrap);return wrap;
}
var DM2CardStyle="background:#fff9ce;color:#333;border:3px solid #8a6d3b;border-radius:14px;padding:20px 24px;text-align:center;box-shadow:0 10px 40px rgba(0,0,0,.5);max-width:96vw;box-sizing:border-box;";
var DM2BtnStyle="margin:6px;padding:9px 20px;border-radius:8px;border:2px solid #8a6d3b;background:#ffe9a8;color:#333;font-weight:700;font-size:15px;cursor:pointer;";
function DM2OpenMultiple(){
  if($n.timeline<3)return;
  void 0!==fx&&fx.isOpen()&&fx.closePopup();
  var max=Math.max(0,Math.floor($n.diamonds));
  var wrap=DM2Overlay('<div style="'+DM2CardStyle+'">'+
    '<div style="font-size:22px;font-weight:800;margin-bottom:6px">📦 Open Multiple Mystery Boxes</div>'+
    '<div style="font-size:14px;margin-bottom:12px">1 diamond per box. The 2X-every-10 still counts.<br>You have <b>'+max+' diamonds</b>.</div>'+
    '<input id="dm2multi-n" type="number" min="1" max="'+max+'" value="'+Math.min(10,max)+'" '+
    'style="font-size:20px;font-weight:700;width:110px;text-align:center;padding:8px;border-radius:8px;border:2px solid #8a6d3b;">'+
    '<div id="dm2multi-cost" style="font-size:14px;margin:10px 0"></div>'+
    '<button id="dm2multi-go" style="'+DM2BtnStyle+'">OPEN!</button>'+
    '<button id="dm2multi-cancel" style="'+DM2BtnStyle+'">Cancel</button></div>');
  var input=wrap.querySelector("#dm2multi-n"),cost=wrap.querySelector("#dm2multi-cost");
  function upd(){var n=Math.floor(Number(input.value)||0);
    cost.textContent=n>0?("Cost: "+n+" diamonds"+(n>max?" — not enough!":"")):"Enter how many to open";}
  input.addEventListener("input",upd);upd();input.focus();input.select();
  wrap.querySelector("#dm2multi-cancel").addEventListener("click",function(){wrap.remove()});
  function go(){
    var n=Math.floor(Number(input.value)||0);
    if(n<1)return;
    if(n>$n.diamonds){cost.textContent="Not enough diamonds — you have "+Math.floor($n.diamonds)+".";return}
    wrap.remove();DM2DoMulti(n);
  }
  wrap.querySelector("#dm2multi-go").addEventListener("click",go);
  input.addEventListener("keydown",function(e){if("Enter"===e.key)go()});
}
function DM2DoMulti(n){
  f$(n);
  var all=[];
  for(var i=0;i<n;i++){
    var items=DM2OpenOnce();           /* sequential: stats keep climbing */
    for(var j=0;j<items.length;j++)all.push(items[j]);
  }
  DM2EquipBest(all);
  DM2AfterOpen();
  try{dogeminer.sound.play("long_sparkle",.6)}catch(e){}
  /* cascade grid that auto-fits the screen */
  var cols=Math.max(1,Math.ceil(Math.sqrt(all.length*1.6)));
  var rows=Math.ceil(all.length/cols);
  var cell=Math.max(34,Math.min(120,Math.floor(Math.min(window.innerWidth*.92/cols,window.innerHeight*.68/rows))));
  var delay=Math.min(45,Math.floor(2400/Math.max(1,all.length)));
  var cards="";
  for(var k=0;k<all.length;k++){
    var it=all[k],isPick="pickaxe"===it[1];
    var name=it[0];
    try{name=isPick?dogeminer.datamanager.getPickaxeName(it[0]):dogeminer.datamanager.getFortuneName(it[0])}catch(e){}
    var sub=isPick?("⛏ "+DM2ClickOf(it).toLocaleString()):"🍀 fortune";
    cards+='<div class="dm2card" style="animation-delay:'+(k*delay)+'ms;width:'+cell+'px;height:'+cell+'px;'+
      'background:'+(isPick?"#ffe9a8":"#dff3ff")+';border:2px solid #8a6d3b;border-radius:10px;'+
      'display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden;padding:2px;box-sizing:border-box;">'+
      '<div style="font-size:'+Math.max(16,cell*.34)+'px;line-height:1">'+(isPick?"⛏️":"🍀")+'</div>'+
      '<div style="font-size:'+Math.max(8,cell*.13)+'px;font-weight:700;line-height:1.1;max-height:2.2em;overflow:hidden">'+name+'</div>'+
      '<div style="font-size:'+Math.max(8,cell*.12)+'px">'+sub+'</div></div>';
    try{it[2].destroy({children:!0})}catch(e){}
  }
  var picks=all.filter(function(x){return"pickaxe"===x[1]}).length;
  var wrap=DM2Overlay('<style>@keyframes dm2pop{0%{transform:scale(0) rotate(-8deg);opacity:0}70%{transform:scale(1.15)}100%{transform:scale(1);opacity:1}}'+
    '.dm2card{animation:dm2pop .35s both}</style>'+
    '<div style="'+DM2CardStyle+'max-height:96vh;overflow:auto;">'+
    '<div style="font-size:22px;font-weight:800;margin-bottom:4px">📦 Opened '+n+' boxes → '+all.length+' items!</div>'+
    '<div style="font-size:14px;margin-bottom:12px">'+picks+' pickaxes, '+(all.length-picks)+' fortunes'+
    (all.length>n?' (2X bonus included!)':'')+'</div>'+
    '<div style="display:grid;grid-template-columns:repeat('+cols+','+cell+'px);gap:6px;justify-content:center;">'+cards+'</div>'+
    '<button id="dm2multi-close" style="'+DM2BtnStyle+'margin-top:14px;">Much wow!</button></div>');
  wrap.querySelector("#dm2multi-close").addEventListener("click",function(){wrap.remove()});
  wrap.addEventListener("click",function(e){if(e.target===wrap)wrap.remove()});
}
function Wx()'''
s = s.replace(anchor, new_fns, 1)
p.write_text(s)
print("patched ok, new size", len(s))
