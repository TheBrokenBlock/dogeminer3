#!/usr/bin/env python3
"""Lootbox mods v2 (Cayden 2026-12-16 evening):
- auto-open buy button: small, under the mystery box in the popup, away
  from the spam-click button row
- +0.5s between the two auto-open 2X item pops
- open-multiple: real game square item icons (rarity color, icon, name)
  in a Pixi grid, stats tooltip on hover, fortune stat totals on the side
- instant SearchDoge upgrade (100 diamonds, permanent, survives timelines)
Both permanent upgrades live on player (mbautoopen / searchinstant), which
is saved whole to file + cloud and untouched by the timeline-reset list.
Idempotent."""
import pathlib, sys
p = pathlib.Path("public/assets/play-HLhH8Fj5.js")
s = p.read_text()
if "DM2SmallAutoBtn" in s:
    sys.exit("already patched")
def rep(old, new):
    global s
    assert old in s, f"not found: {old[:110]}"
    s = s.replace(old, new, 1)

# defaults: permanent instant-search flag
rep("mbautoopen:!1,mbautoequip:!0,", "mbautoopen:!1,mbautoequip:!0,searchinstant:!1,")

# auto-open buy button out of the spam-click row
rep('o.buttons=[Nx(42,"OPEN NOW",()=>{})],$n.timeline>=3&&!$n.mbautoopen&&o.buttons.push(DM2ABtn()))',
    'o.buttons=[Nx(42,"OPEN NOW",()=>{})])')
rep('o.buttons=[DM2B()],$n.timeline>=3&&o.buttons.push(DM2MBtn()),$n.timeline>=3&&!$n.mbautoopen&&o.buttons.push(DM2ABtn()),o.buttons.push(zx()));',
    'o.buttons=[DM2B()],$n.timeline>=3&&o.buttons.push(DM2MBtn()),o.buttons.push(zx()));')
# small button under the box image/text area instead
rep('var r=new Zx(o,function(e,t){Cx(e,t,r)},Ck(),e);',
    '$n.timeline>=3&&!$n.mbautoopen&&DM2SmallAutoBtn(i);var r=new Zx(o,function(e,t){Cx(e,t,r)},Ck(),e);')

# +0.5s between auto-open 2X pops
rep("})(items[i],i*450);", "})(items[i],i*950);")

# instant search: search interval/chance
rep("function yN(e){e||=dogeminer.player,e.timeline>1?(hN=uN,iN=oN):hN=17e3}",
    "function yN(e){e||=dogeminer.player,e.searchinstant?(hN=800,iN=[1]):e.timeline>1?(hN=uN,iN=oN):hN=17e3}")

# instant search: small transparent button only while searching
rep("this.searchingContainer.addChild(o),this.searchingContainer.addChild(this.searchDog)}showLocked()",
    "this.searchingContainer.addChild(o),this.searchingContainer.addChild(this.searchDog),"
    "dogeminer.player.searchinstant||DM2SearchBtn(this,e,t)}showLocked()")

# --- replace DM2DoMulti HTML grid with real Pixi item squares ---
start = s.index("function DM2DoMulti(n){")
end = s.index("function Wx()", start)
new_multi = r'''function DM2FortuneTotals(all){
  var totals={};
  for(var i=0;i<all.length;i++){
    if("fortune"!==all[i][1])continue;
    var stats=all[i][3]&&all[i][3][1]||[];
    for(var j=0;j<stats.length;j++){
      var a=stats[j][0],v=Number(stats[j][1]);
      if(isFinite(v))totals[a]=(totals[a]||0)+v;
    }
  }
  return totals;
}
function DM2SmallBtn(label,w,h,alpha,onClick){
  var c=new p;
  var bg=new H;bg.roundRect(0,0,w,h,10).fill({color:16711864,alpha:.92}).stroke({width:2,color:9071675,alpha:.9});
  c.addChild(bg);
  var t=new qr(label,{fontSize:15,fontWeight:"bold",fill:"#543006",stroke:!1},!1,w-8);
  t.anchor.x=.5;t.anchor.y=.5;t.position.x=w/2;t.position.y=h/2;c.addChild(t);
  c.alpha=alpha;c.eventMode="static";c.cursor="pointer";
  c.on("pointerover",function(){c.alpha=1});
  c.on("pointerout",function(){c.alpha=alpha});
  c.on("pointerdown",function(e){e&&e.stopPropagation&&e.stopPropagation();onClick()});
  return c;
}
function DM2SmallAutoBtn(container){
  var btn=DM2SmallBtn("⚡ AUTO-OPEN UPGRADE: 100 DIAMONDS",250,30,.88,DM2BuyAuto);
  btn.position.x=0;btn.position.y=258;
  container.addChild(btn);
}
function DM2SearchBtn(box,w,h){
  var btn=DM2SmallBtn("⚡ INSTANT SEARCH: 100 DIAMONDS",Math.min(250,w-16),28,.5,function(){
    var pl=dogeminer.player;
    if(pl.searchinstant)return;
    if(pl.diamonds<100){
      uu({id:"searchnodia",title:"NOT ENOUGH DIAMONDS",info:"Instant Search costs 100 diamonds",
      details:"You have <green>"+pl.diamonds+"</green> diamonds. This upgrade is permanent and survives timeline changes.",
      type:"info",onClick:function(){}});return;
    }
    dogeminer.helperfunctions.removeDiamonds(100);
    pl.searchinstant=!0;
    try{dogeminer.saves.saveGame(!0,!1,!0)}catch(e){}
    try{dogeminer.sound.play("long_sparkle",.5)}catch(e){}
    uu({id:"searchbought",title:"INSTANT SEARCH UNLOCKED!",info:"SearchDoges find upgrades instantly now",
    details:"Permanent upgrade — it saves with your game and does <green>not</green> reset when you change timelines.",
    type:"info",onClick:function(){}});
    try{box.showSearching()}catch(e){}
  });
  btn.position.x=Math.floor((w-Math.min(250,w-16))/2);
  btn.position.y=h-38;
  box.searchingContainer.addChild(btn);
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
  /* Real game UI: the actual square item icons (rarity gradient, icon,
     name) in a cascading Pixi grid, hover for the real stats tooltip,
     fortune stat totals on the side. */
  var stage=dogeminer.gamecanvas.getStage();
  var area=Go.getCurrentData().area;
  var overlay=new p;overlay.eventMode="static";
  var dim=new H;dim.rect(0,0,area.width,area.height).fill({color:0,alpha:.72});
  overlay.addChild(dim);
  var panelW=Math.min(area.width*.96,1020),panelH=Math.min(area.height*.94,740);
  var px=(area.width-panelW)/2,py=(area.height-panelH)/2;
  var panel=new H;panel.roundRect(px,py,panelW,panelH,24)
    .fill({color:16775182,alpha:1}).stroke({width:4,color:9071675,alpha:1});
  overlay.addChild(panel);
  var picks=all.filter(function(x){return"pickaxe"===x[1]});
  var title=new qr("📦 Opened "+n+" boxes → "+all.length+" items!",
    {fontSize:30,fontWeight:"bold",fill:"#543006",stroke:!1},!1,panelW-40);
  title.anchor.x=.5;title.position.x=area.width/2;title.position.y=py+16;
  overlay.addChild(title);
  var sub=new qr(picks.length+" pickaxes, "+(all.length-picks.length)+" fortunes"+
    (all.length>n?" (2X bonus included!)":"")+"  •  hover an item for its stats",
    {fontSize:17,fill:"#543006",stroke:!1},!1,panelW-40);
  sub.anchor.x=.5;sub.position.x=area.width/2;sub.position.y=py+56;
  overlay.addChild(sub);
  /* side panel: total fortune stats gained */
  var sideW=240,gridW=panelW-sideW-36,gridH=panelH-170;
  var sideX=px+panelW-sideW-14,sideY=py+96;
  var sideBg=new H;sideBg.roundRect(sideX,sideY,sideW,gridH,16)
    .fill({color:16711864,alpha:.55}).stroke({width:2,color:9071675,alpha:.8});
  overlay.addChild(sideBg);
  var totals=DM2FortuneTotals(all),lines=["FORTUNE STATS GAINED",""];
  var keys=Object.keys(totals);
  if(!keys.length)lines.push("(no fortunes)");
  for(var k=0;k<keys.length;k++){
    var label=keys[k];
    try{var ad=dogeminer.datamanager.getAttributeData(keys[k]);
      label=(ad&&ad.value?ad.value+" ":"")+keys[k]}catch(e){}
    var val=totals[keys[k]];
    try{val=dogeminer.helperfunctions.beautifyCoins(val,"")}catch(e){val=Math.round(val*100)/100}
    lines.push("+"+val+"  "+label);
  }
  if(picks.length){
    var best=Math.max.apply(null,picks.map(DM2ClickOf));
    lines.push("","BEST NEW PICKAXE","⛏ "+best.toLocaleString()+" click");
  }
  var sideText=new qr(lines.join("\n"),{fontSize:16,fill:"#543006",stroke:!1},!1,sideW-20);
  sideText.position.x=sideX+12;sideText.position.y=sideY+12;
  overlay.addChild(sideText);
  /* cascading grid of real item squares */
  var cols=Math.max(1,Math.ceil(Math.sqrt(all.length*(gridW/gridH))));
  var rows=Math.ceil(all.length/cols);
  var cell=Math.max(30,Math.min(150,Math.floor(Math.min(gridW/cols,gridH/rows))-6));
  var gridX=px+18+(gridW-cols*(cell+6))/2,gridY=py+96;
  var delay=Math.min(45,Math.floor(2400/Math.max(1,all.length)));
  var tooltipLayer=new p;tooltipLayer.eventMode="none";
  all.forEach(function(it,idx){
    var spr=it[2];
    var col=idx%cols,row=Math.floor(idx/cols);
    var tx=gridX+col*(cell+6),ty=gridY+row*(cell+6);
    spr.scale.set(cell/200,cell/200);
    spr.position.x=tx;spr.position.y=ty;
    spr.alpha=0;spr.eventMode="static";spr.cursor="pointer";
    if(spr.myTooltip){
      var tip=spr.myTooltip;
      spr.removeChild(tip);tip.visible=!1;tip.scale.set(1,1);
      tooltipLayer.addChild(tip);
      spr.on("pointerover",function(){
        tip.visible=!0;
        tip.position.x=Math.max(px+6,Math.min(tx+cell-40,px+panelW-250));
        tip.position.y=Math.max(py+6,Math.min(ty,py+panelH-235));
      });
      spr.on("pointerout",function(){tip.visible=!1});
    }
    overlay.addChild(spr);
    setTimeout(function(){
      if(spr.destroyed)return;
      var t0=performance.now();
      (function anim(){
        if(spr.destroyed)return;
        var k=Math.min(1,(performance.now()-t0)/320);
        spr.alpha=k;
        var sc=(cell/200)*(0.4+0.6*k+0.18*Math.sin(k*Math.PI));
        spr.scale.set(sc,sc);
        if(k<1)requestAnimationFrame(anim);else spr.scale.set(cell/200,cell/200);
      })();
    },idx*delay);
  });
  overlay.addChild(tooltipLayer);
  var closeBtn=DM2SmallBtn("Much wow!",180,38,1,function(){
    try{overlay.destroy({children:!0})}catch(e){}
  });
  closeBtn.position.x=area.width/2-90;
  closeBtn.position.y=py+panelH-54;
  overlay.addChild(closeBtn);
  stage.addChild(overlay);
}
'''
s = s[:start] + new_multi + s[end:]
p.write_text(s)
print("patched v2 ok, size", len(s))
