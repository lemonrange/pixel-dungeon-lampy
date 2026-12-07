
import json, math
from PIL import Image, ImageDraw, ImageFont

data = json.load(open(r"analysis/rdi.json", encoding="utf-8"))
d  = [r["d"] for r in data]
mn = [r["min"] for r in data]; md = [r["median"] for r in data]
av = [r["mean"] for r in data]; mx = [r["max"] for r in data]
ratio = [r["max"]/r["min"] for r in data]

W,H = 1600, 1040
img = Image.new("RGB", (W,H), "#fbfaf7")
dr  = ImageDraw.Draw(img)
F = lambda s: ImageFont.truetype(r"C:\Windows\Fonts\msjh.ttc", s)

INK="#12263f"; MUT="#6b7c93"; GRID="#dcd6c8"
BLUE="#1f4e8c"; ORANGE="#d97706"; RED="#b91c1c"; GREEN="#15803d"

X0,X1 = 118, 1520
A0,A1 = 150, 640          # 主圖
B0,B1 = 742, 946          # 帶寬圖
lo, hi = math.log10(95), math.log10(42000)
x  = lambda t: X0 + (t/33)*(X1-X0)
yA = lambda v: A1 - (math.log10(max(v,95))-lo)/(hi-lo)*(A1-A0)

dr.text((X0, 34), "深淵戒律 × 0–33 階：困難度指數 RDI 分布", font=F(34), fill=INK)
dr.text((X0, 84), "RDI = 戰鬥消耗 × 經濟緊縮^0.5 × 容錯壓縮，0 階 = 100（Y 軸對數）", font=F(19), fill=MUT)

for v in [100,300,1000,3000,10000,30000]:
    y = yA(v)
    dr.line([(X0,y),(X1,y)], fill=GRID, width=1)
    dr.text((X0-14, y-11), f"{v:,}", font=F(18), fill=MUT, anchor="ra")

dr.polygon([(x(a),yA(b)) for a,b in zip(d,mx)] + [(x(a),yA(b)) for a,b in zip(reversed(d),reversed(mn))],
           fill="#f7d9d3")
for series,color,w in [(mx,RED,2),(mn,GREEN,2)]:
    dr.line([(x(a),yA(b)) for a,b in zip(d,series)], fill=color, width=w)
dr.line([(x(a),yA(b)) for a,b in zip(d,md)], fill=BLUE, width=4)

pts=[(x(a),yA(b)) for a,b in zip(d,av)]
for i in range(len(pts)-1):
    seg = pts[i:i+2]
    if i%2==0: dr.line(seg, fill=ORANGE, width=3)

dr.line([(X0,A1),(X1,A1)], fill=INK, width=2)
dr.line([(X0,A0),(X0,A1)], fill=INK, width=2)
for t in range(0,34,2):
    dr.line([(x(t),A1),(x(t),A1+7)], fill=INK, width=2)
    dr.text((x(t), A1+12), str(t), font=F(18), fill=INK, anchor="ma")
dr.text(((X0+X1)/2, A1+46), "戒律深度（0 階 = 無戒律，33 = 全滿）", font=F(20), fill=INK, anchor="ma")

dr.rectangle([X0+24,A0+14,X0+300,A0+178], fill="#fbfaf7", outline=GRID, width=2)
for lab,col,yy in [("最陰間 Max（全開高壓）",RED,A0+30), ("中位數 Median（一般組合）",BLUE,A0+70),
                   ("平均 Mean（含極端值）",ORANGE,A0+110), ("最軟柿子 Min（挑軟肋）",GREEN,A0+150)]:
    dr.line([(X0+40,yy+9),(X0+76,yy+9)], fill=col, width=4)
    dr.text((X0+86,yy), lab, font=F(17), fill=col)

for t,txt,yy in [(25,"24→25  +3,361",A0+8),(30,"29→30  +5,983",A0+40)]:
    dr.line([(x(t),A0),(x(t),A1)], fill="#9aa7b8", width=1)
    dr.text((x(t)-10, yy), txt, font=F(18), fill=RED, anchor="ra")

dr.text((X0, B0-40), "同一深度的軟柿子／陰間差距（Max ÷ Min）", font=F(22), fill=INK)
ymax = 46
yB = lambda v: B1 - (v/ymax)*(B1-B0)
for tick in [0,15,30,45]:
    y=yB(tick); dr.line([(X0,y),(X1,y)], fill=GRID, width=1)
    dr.text((X0-14,y-11), f"{tick}x", font=F(17), fill=MUT, anchor="ra")
bw = (X1-X0)/34
for t,r in zip(d,ratio):
    col = "#e8a33d" if r<15 else ("#d9713a" if r<35 else "#b91c1c")
    dr.rectangle([X0+t*bw+3, yB(r), X0+(t+1)*bw-3, B1], fill=col)
best = max(range(34), key=lambda i: ratio[i])
dr.text((X0+best*bw+bw/2, yB(ratio[best])-26), f"{best} 階：{ratio[best]:.0f} 倍", font=F(19), fill=RED, anchor="ma")
for t in range(0,34,2):
    dr.text((x(t), B1+9), str(t), font=F(15), fill=MUT, anchor="ma")

dr.line([(X0,B1),(X1,B1)], fill=INK, width=2)
dr.text((X0, H-34), "資料來源：js/meta-progression.js 11 組戒律描述數值，全枚舉 4^11 = 4,194,304 種合法組合；戒律目前僅存檔與顯示，尚未接入戰鬥數值（推導非實測）",
        font=F(15), fill=MUT)
img.save("analysis/rdi_0_33.png")
print("saved", img.size, "peak ratio", round(ratio[best],1))
