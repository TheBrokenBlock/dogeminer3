#!/usr/bin/env python3
"""Lootbox v3: instant-search button moved to bottom of upgrades tab
(per-slot button was unclickable: searchingContainer.interactiveChildren
is false), multi-open UI in game theme with normal buttons + game X,
per-item sounds, 0.25s cascade. Idempotent."""
import pathlib, sys
p = pathlib.Path("public/assets/play-HLhH8Fj5.js")
s = p.read_text()
if "DM2SearchTabBtn" in s:
    sys.exit("already patched")
def rep(old, new):
    global s
    assert old in s, f"not found: {old[:110]}"
    s = s.replace(old, new, 1)

# remove per-slot button, add one at bottom of upgrades tab on init/reset
rep(",dogeminer.player.searchinstant||DM2SearchBtn(this,e,t)}showLocked()", "}showLocked()")
rep("PN(),kN=!1}function AN()", "PN(),DM2SearchTabBtn(YG),kN=!1}function AN()")

# game-themed small button (popup gradient cream, gold border, white/gold text)
rep('bg.roundRect(0,0,w,h,10).fill({color:16711864,alpha:.92}).stroke({width:2,color:9071675,alpha:.9});',
    'bg.roundRect(0,0,w,h,12).fill({color:16775149,alpha:.97}).stroke({width:3,color:14589141,alpha:1});')
rep('var t=new qr(label,{fontSize:15,fontWeight:"bold",fill:"#543006",stroke:!1},!1,w-8);',
    'var t=new qr(label,{fontSize:16,fontWeight:"bold",fill:"#ffffff",stroke:"#b09054",strokeThickness:4,lineJoin:"round"},!1,w-8);')

# replace DM2SearchBtn with tab-bottom version
start = s.index("function DM2SearchBtn(box,w,h){")
end = s.index("function DM2DoMulti(n){", start)
new_search = r'''function DM2SearchTabBtn(container){
  if(!container||container.destroyed)return;
  var old=container.getChildByName&&container.getChildByName("dm2searchbtn");
  if(old)try{old.destroy({children:!0})}catch(e){}
  if(dogeminer.player.searchinstant)return;
  var data=Go.getCurrentData(),ub=data.modules.upgradebox;
  var w=320,btn=DM2SmallBtn("⚡ INSTANT SEARCHDOGES: 100 DIAMONDS",w,36,.78,function(){
    var pl=dogeminer.player;
    if(pl.searchinstant)return;
    if(pl.diamonds<100){
      uu({id:"searchnodia",title:"NOT ENOUGH DIAMONDS",info:"Instant SearchDoges costs 100 diamonds",
      details:"You have <green>"+pl.diamonds+"</green> diamonds. This upgrade is permanent and survives timeline changes.",
      type:"info",onClick:function(){}});return;
    }
    dogeminer.helperfunctions.removeDiamonds(100);
    pl.searchinstant=!0;
    try{dogeminer.saves.saveGame(!0,!1,!0)}catch(e){}
    try{dogeminer.sound.play("long_sparkle",.5)}catch(e){}
    uu({id:"searchbought",title:"INSTANT SEARCHDOGES!",info:"Upgrades show up instantly now",
    details:"Permanent upgrade — it saves with your game and does <green>not</green> reset when you change timelines.",
    type:"info",onClick:function(){}});
    try{btn.destroy({children:!0})}catch(e){}
  });
  btn.name="dm2searchbtn";
  if("phone"===dogeminer.device){
    btn.position.x=Math.max(4,(data.area.width-w)/2);
    btn.position.y=ub.height+24;
  }else{
    btn.position.x=5+Math.max(0,(ub.width-w)/2);
    btn.position.y=3*(ub.height+ub.margins)+16;
  }
  container.addChild(btn);
}
'''
s = s[:start] + new_search + s[end:]

# multi-open panel in game popup theme
rep("panel.roundRect(px,py,panelW,panelH,24)\n    .fill({color:16775182,alpha:1}).stroke({width:4,color:9071675,alpha:1});",
    "panel.roundRect(px,py,panelW,panelH,24)\n    .fill({color:16775173,alpha:1}).stroke({width:6,color:14589141,alpha:1});")
rep('{fontSize:30,fontWeight:"bold",fill:"#543006",stroke:!1}',
    '{fontSize:34,fontWeight:"bold",fill:"#ffffff",stroke:"#dea435",strokeThickness:6,lineJoin:"round"}')
rep('{fontSize:17,fill:"#543006",stroke:!1}', '{fontSize:17,fill:"#5a4a2a",stroke:!1}')
rep(".fill({color:16711864,alpha:.55}).stroke({width:2,color:9071675,alpha:.8});",
    ".fill({color:16775149,alpha:.8}).stroke({width:3,color:14589141,alpha:.9});")
rep('{fontSize:16,fill:"#543006",stroke:!1}', '{fontSize:16,fill:"#5a4a2a",stroke:!1}')

# 0.25s cascade + per-item game sound
rep("var delay=Math.min(45,Math.floor(2400/Math.max(1,all.length)));",
    "var delay=250;")
rep("""    setTimeout(function(){
      if(spr.destroyed)return;""",
    """    setTimeout(function(){
      if(spr.destroyed)return;
      try{dogeminer.sound.play("pickaxe"===it[1]?"receive_pickaxe":"select2",.18)}catch(e){}""")

# normal game X + normal game button to close
rep("""  var closeBtn=DM2SmallBtn("Much wow!",180,38,1,function(){
    try{overlay.destroy({children:!0})}catch(e){}
  });
  closeBtn.position.x=area.width/2-90;
  closeBtn.position.y=py+panelH-54;
  overlay.addChild(closeBtn);""",
    """  function closeOverlay(){try{dogeminer.sound.play("swipe_fast_low",.3)}catch(e){}
    try{overlay.destroy({children:!0})}catch(e){}}
  try{
    var xBtn=new ou(closeOverlay,{size:34}).getStage();
    xBtn.position.set(px+panelW-46,py+10);
    overlay.addChild(xBtn);
  }catch(e){}
  var closeBtn=Nx(48,"MUCH WOW!",closeOverlay);
  closeBtn.sprite.position.x=area.width/2-closeBtn.sprite.width/2;
  closeBtn.sprite.position.y=py+panelH-62;
  overlay.addChild(closeBtn.sprite);""")

# input overlay: game theme, X button, sounds
rep('var DM2CardStyle="background:#fff9ce;color:#333;border:3px solid #8a6d3b;border-radius:14px;padding:20px 24px;text-align:center;box-shadow:0 10px 40px rgba(0,0,0,.5);max-width:96vw;box-sizing:border-box;";',
    'var DM2CardStyle="position:relative;background:linear-gradient(#fff9e5,#feeebd);color:#5a4a2a;border:4px solid #dea435;border-radius:18px;padding:22px 26px;text-align:center;box-shadow:0 10px 40px rgba(0,0,0,.5);max-width:96vw;box-sizing:border-box;font-family:DogeSans,sans-serif;";')
rep('var DM2BtnStyle="margin:6px;padding:9px 20px;border-radius:8px;border:2px solid #8a6d3b;background:#ffe9a8;color:#333;font-weight:700;font-size:15px;cursor:pointer;";',
    'var DM2BtnStyle="margin:6px;padding:10px 22px;border-radius:12px;border:3px solid #dea435;background:#feeebd;color:#fff;font-family:DogeSans,sans-serif;font-weight:700;font-size:16px;cursor:pointer;text-shadow:0 0 4px #b09054,0 2px 0 #b09054;";')
rep("""  var wrap=DM2Overlay('<div style="'+DM2CardStyle+'">'+
    '<div style="font-size:22px;font-weight:800;margin-bottom:6px">📦 Open Multiple Mystery Boxes</div>'+""",
    """  try{dogeminer.sound.play("pop1",.4)}catch(e){}
  var wrap=DM2Overlay('<div style="'+DM2CardStyle+'">'+
    '<button id="dm2multi-x" style="position:absolute;top:6px;right:10px;border:none;background:none;font-size:24px;font-weight:800;color:#b09054;cursor:pointer;">✕</button>'+
    '<div style="font-size:26px;font-weight:800;margin-bottom:6px;color:#fff;text-shadow:0 0 5px #dea435,0 2px 0 #dea435;">📦 Open Multiple Mystery Boxes</div>'+""")
rep('wrap.querySelector("#dm2multi-cancel").addEventListener("click",function(){wrap.remove()});',
    'wrap.querySelector("#dm2multi-cancel").addEventListener("click",function(){wrap.remove()});\n'
    '  wrap.querySelector("#dm2multi-x").addEventListener("click",function(){try{dogeminer.sound.play("swipe_fast_low",.3)}catch(e){}wrap.remove()});')

p.write_text(s)
print("patched v3 ok, size", len(s))
