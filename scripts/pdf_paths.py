"""Shared source PDF path conversion without changing source coordinates."""
import math
import fitz

def number(v):return f'{v:.4f}'.rstrip('0').rstrip('.')
def xy(p):return f'{number(p.x)} {number(p.y)}'
def drawing_path(d,tolerance=.02):
 commands=[];rings=[];ring=[];last=None;start=None
 def finish():
  nonlocal ring,last,start
  if ring:
   rings.append(ring);ring=[]
  last=None;start=None
 for item in d['items']:
  kind=item[0]
  if kind=='re':
   finish();r=item[1];points=[r.tl,r.tr,r.br,r.bl]
   if item[2]<0:points.reverse()
   commands.append('M'+' L'.join(xy(p) for p in points)+' Z');rings.append([(p.x,p.y) for p in points]+[(points[0].x,points[0].y)]);continue
  if kind=='qu':
   finish();q=item[1];points=[q.ul,q.ur,q.lr,q.ll];commands.append('M'+' L'.join(xy(p) for p in points)+' Z');rings.append([(p.x,p.y) for p in points]+[(points[0].x,points[0].y)]);continue
  if kind not in ['l','c']:continue
  a=item[1]
  if last is None or abs(a-last)>tolerance:
   finish();start=a;commands.append('M'+xy(a));ring=[(a.x,a.y)]
  if kind=='l':
   end=item[2];commands.append('L'+xy(end));ring.append((end.x,end.y))
  else:
   a,b,c,end=item[1:];commands.append('C'+' '.join(xy(p) for p in [b,c,end]))
   for j in range(1,33):
    t=j/32;ring.append(tuple((1-t)**3*a[k]+3*(1-t)**2*t*b[k]+3*(1-t)*t*t*c[k]+t**3*end[k] for k in [0,1]))
  last=end
  if start is not None and abs(last-start)<=tolerance:
   commands.append('Z');finish()
 if ring:
  if d.get('closePath') or d['type'] in ['f','fs','clip']:commands.append('Z');ring.append(ring[0])
  finish()
 return ' '.join(commands),rings

