
import json, math
from PIL import Image, ImageDraw, ImageFont

D=json.load(open("analysis/sim.json",encoding="utf-8"))
S1,S2,S3,S4,CON=D["s1"],D["s2"],D["s3"],D["s4"],D["contrib"]
INK="#12263f"; MUT="#6b7c93"; GRID="#ddd7c9"; BG="#fbfaf7"
RED="#b91c1c"; AMBER="#d97706"; BLUE="#1f4e8c"; GREEN="#15803d"; GRAY="#9aa7b8"; PURPLE="#6d28d9"
def F(s): return ImageFont.truetype(r"C:\Windows\Fonts\msjh.ttc", s)
def canvas(w,h,title,sub):
    im=Image.new("RGB",(w,h),BG); d=ImageDraw.Draw(im)
    d.text((54,32),title,font=F(30),fill=INK)
    d.text((54,76),sub,font=F(17),fill=MUT)
    return im,d
def save(im,name): im.save("analysis/"+name); print("saved",name)

# ---------- 圖1：空過率與出牌利用率 ----------
im,d=canvas(1280,700,"圖1　空過率與每回合實際出牌數","10,000 回合模擬抽牌；空過＝手牌完全沒有數字卡，無熔合＝場上無任何可合成配對")
X0,X1=210,1080; top,bot=150,610
d.line([(X0,bot),(X0,top)],fill=INK,width=2)
for v in [0,25,50,75,100]:
    y=bot-(v/100)*(bot-top); d.line([(X0,y),(X1,y)],fill=GRID,width=1)
    d.text((X0-12,y-10),str(v)+"%",font=F(15),fill=MUT,anchor="ra")
n=len(S1); bh=(bot-top)/n
for i,r in enumerate(S1):
    yc=top+bh*(i+0.5); h=bh*0.32
    d.text((X0-16,yc),r["id"]+" "+r["name"],font=F(16),fill=INK,anchor="rm")
    w1=(r["noCombo"]/100)*(X1-X0); w2=(r["dead"]/100)*(X1-X0)
    d.rectangle([X0,yc-h-2,X0+w1,yc-2],fill="#f0b45c")
    d.rectangle([X0,yc+2,X0+w2,yc+h+2],fill=RED)
    if X0+w1 > X1-150:
        d.text((X1-10,yc-16),f'無熔合 {r["noCombo"]:.0f}%',font=F(14),fill=INK,anchor="ra")
    else:
        d.text((X0+w1+8,yc-16),f'無熔合 {r["noCombo"]:.0f}%',font=F(14),fill=AMBER)
    if r["dead"]>0.5: d.text((X0+w2+8,yc+2),f'空過 {r["dead"]:.1f}%',font=F(14),fill=RED)
    d.text((X1+66,yc),f'{r["avgPlaced"]:.1f} 張',font=F(15),fill=BLUE,anchor="lm")
d.text((X1+66,top-26),"平均出牌",font=F(15),fill=BLUE)
d.text(((X0+X1)/2,bot+18),"手牌空過／無可熔合比例（%）",font=F(16),fill=INK,anchor="ma")
save(im,"fig1_deadhand.png")

# ---------- 圖2：防禦覆蓋 vs 穿透 vs 溢出 ----------
im,d=canvas(1280,700,"圖2　防禦覆蓋、穿盾與護盾溢出","每回合擲怪物攻擊（普通戰 2 顆骰）；格擋＝全額抵擋，祭壇＝數字總和×60% 轉護盾")
X0,X1=210,930; top,bot=150,610; n=len(S2); bh=(bot-top)/n
d.line([(X0,bot),(X0,top)],fill=INK,width=2)
for v in [0,25,50,75,100]:
    xx=X0+(v/100)*(X1-X0); d.line([(xx,bot),(xx,top)],fill=GRID,width=1)
    d.text((xx,bot+8),str(v)+"%",font=F(15),fill=MUT,anchor="ma")
for i,r in enumerate(S2):
    yc=top+bh*(i+0.5); h=bh*0.5
    d.text((X0-16,yc),r["id"]+" "+r["name"],font=F(16),fill=INK,anchor="rm")
    w1=(r["defRate"]/100)*(X1-X0); w2=X1-X0
    d.rectangle([X0,yc-h,X0+w1,yc+h],fill=BLUE)
    d.rectangle([X0+w1,yc-h,X0+w2,yc+h],fill=RED)
    if r["defRate"]>=12: d.text((X0+w1/2,yc),f'{r["defRate"]:.0f}%',font=F(15),fill="#ffffff",anchor="mm")
    d.text((X1+12,yc),f'穿透傷害 {r["pierce"]:.0f}% ・ 溢出 {r["overflow"]:.0f}%',font=F(14),fill=RED,anchor="lm")
d.rectangle([X0,top-40,X0+18,top-24],fill=BLUE); d.text((X0+26,top-42),"有防禦的回合",font=F(15),fill=BLUE)
d.rectangle([X0+180,top-40,X0+198,top-24],fill=RED); d.text((X0+206,top-42),"無防禦被穿盾",font=F(15),fill=RED)
save(im,"fig2_defense.png")

# ---------- 圖3：爆發天花板 vs 首領血量 ----------
im,d=canvas(1280,720,"圖3　單回合爆發天花板 vs 首領血量","真實 calculateDamage；每流派 2,500 回合；玩家牌組固定（不隨層數成長），重點是 P95 與首領血量的差距")
X0,X1=110,1180; top,bot=180,600
lo,hi=math.log10(8),math.log10(1600)
y=lambda v: bot-(math.log10(max(v,8))-lo)/(hi-lo)*(bot-top)
for v in [10,30,100,300,1000]:
    yy=y(v); d.line([(X0,yy),(X1,yy)],fill=GRID,width=1); d.text((X0-12,yy-9),str(v),font=F(15),fill=MUT,anchor="ra")
gw=(X1-X0)/len(S3)
cols={"p50":"#93c5fd","p95":"#3b82f6","max":"#1e3a8a"}
for i,r in enumerate(S3):
    L=r["layers"]["1"]; gx=X0+gw*i; bw=gw*0.22
    for j,key in enumerate(["p50","p95","max"]):
        v=L[key]; x=gx+gw*0.14+j*bw
        d.rectangle([x,y(v),x+bw*0.82,bot],fill=cols[key])
    d.text((gx+gw/2,bot+10),r["id"],font=F(16),fill=INK,anchor="ma")
    d.text((gx+gw/2,bot+32),f'P95 {L["p95"]} / Max {L["max"]}',font=F(12),fill=MUT,anchor="ma")
for hp,lab in [(150,"L1 首領 150"),(384,"L3 首領 384"),(983,"L5 首領 983")]:
    yy=y(hp); d.line([(X0,yy),(X1,yy)],fill=RED,width=2)
    d.text((X1-4,yy-20),lab,font=F(15),fill=RED,anchor="ra")
for j,(key,lab) in enumerate([("p50","P50 中位"),("p95","P95"),("max","單場最高")]):
    d.rectangle([X0+40+j*120,top-46,X0+58+j*120,top-30],fill=cols[key])
    d.text((X0+66+j*120,top-48),lab,font=F(15),fill=INK)
save(im,"fig3_burst.png")

# ---------- 圖4：熔合次數／最高點數／孤卡率 ----------
im,d=canvas(1280,700,"圖4　戰地熔合產出與高點孤卡率","每場 6 回合、1,500 場／流派；孤卡＝場上最高點卡當回合無相鄰同卡可合，且手上也沒有")
X0,X1=110,1180; top,bot=170,590
mx=max(r["merges"] for r in S4) or 1
gw=(X1-X0)/len(S4)
for i,r in enumerate(S4):
    gx=X0+gw*i; bh=(r["merges"]/0.6)*(bot-top)
    d.rectangle([gx+gw*0.2,bot-bh,gx+gw*0.5,bot],fill=AMBER)
    d.text((gx+gw*0.35,bot-bh-20),f'{r["merges"]:.2f}',font=F(14),fill=AMBER,anchor="ma")
    d.text((gx+gw*0.35,bot+10),r["id"],font=F(15),fill=INK,anchor="ma")
    d.text((gx+gw*0.35,bot+30),f'孤卡 {r["orphan"]:.0f}%',font=F(13),fill=RED,anchor="ma")
    d.text((gx+gw*0.35,bot+48),f'最高 {r["maxP95"]}',font=F(13),fill=BLUE,anchor="ma")
d.text((X0,top-40),"每回合平均熔合次數（上限刻度 0.6）",font=F(16),fill=AMBER)
d.text((X0,top-14),"下方：該流派平均孤卡佔格率 ／ 最高點數 P95",font=F(15),fill=MUT)
d.line([(X0,bot),(X1,bot)],fill=INK,width=2)
save(im,"fig4_fusion.png")

# ---------- 圖5：戒律邊際貢獻 ----------
NAMES={"g1_1":"厚甲 I","g1_2":"厚甲 II","g2_1":"利爪 I","g2_2":"狂暴 II","g3_1":"菁英增援 I","g3_2":"雙重詞綴 II",
 "g4_1":"碎石阻斷 I","g4_2":"四角封鎖 II","g5_1":"微幅損耗 I","g5_2":"過載衰變 II","g6_1":"迷霧干擾 I","g6_2":"重壓牌組 II",
 "g7_1":"賞金削減 I","g7_2":"貧瘠荒原 II","g8_1":"稅率上調 I","g8_2":"物資短缺 II","g9_1":"傷口難癒 I","g9_2":"枯竭詛咒 II",
 "g10_1":"共鳴減弱 I","g10_2":"槽位受限 II","g11_1":"緊迫節奏 I","g11_2":"深淵侵蝕 II"}
CON2=sorted(CON,key=lambda c:c["share"])
im,d=canvas(1280,760,"圖5　11 條戒律的邊際致命度（邊際貢獻排行）","以 419 萬組合對 log RDI 做迴歸（每組以 3 階為基準），換算為貢獻佔比")
X0,X1=170,1000; top,bot=140,690
n=len(CON2); bh=(bot-top)/n
mx=max(c["share"] for c in CON2)
d.line([(X0,bot),(X0,top)],fill=INK,width=2)
for i,c in enumerate(CON2):
    yc=top+bh*(i+0.5); h=bh*0.62
    w=(c["share"]/mx)*(X1-X0)
    col=RED if c["share"]>=12 else (AMBER if c["share"]>=6 else GRAY)
    d.rectangle([X0,yc-h/2,X0+w,yc+h/2],fill=col)
    d.text((X0-12,yc),NAMES.get(c["tag"],c["tag"]),font=F(15),fill=INK,anchor="rm")
    d.text((X0+w+8,yc),f'{c["share"]:.1f}%',font=F(14),fill=col,anchor="lm")
d.text((X0,bot+18),"貢獻佔比（%）",font=F(15),fill=MUT)
save(im,"fig5_edicts.png")
