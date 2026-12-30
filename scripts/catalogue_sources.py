"""Catalogue every archive document, normalise review images and retain source hashes."""
from pathlib import Path
from io import BytesIO
import zipfile,hashlib,json,fitz
from PIL import Image,ImageOps
root=Path(__file__).resolve().parent.parent;out=root/'public/source-review';out.mkdir(exist_ok=True)
records=[]
with zipfile.ZipFile(root/'1.zip') as z:
 for info in z.infolist():
  if info.is_dir():continue
  data=z.read(info);name=Path(info.filename).name;record=dict(name=name,archivePath=info.filename,bytes=info.file_size,sha256=hashlib.sha256(data).hexdigest(),previews=[],review='pending',measurementUse='Reference only; do not overwrite approved inventory')
  if name.endswith('.jpg'):
   im=ImageOps.exif_transpose(Image.open(BytesIO(data))).convert('RGB')
   if im.width/im.height>1.7:im=im.rotate(90,expand=True)
   im.thumbnail((2300,3000));filename=Path(name).stem+'.jpg';im.save(out/filename,quality=92)
   record['previews']=['/source-review/'+filename];record['pages']=1
  else:
   d=fitz.open(stream=data,filetype='pdf');record['pages']=len(d)
   if name=='sectar 5   map joint new.pdf':
    record['previews']=['/layout-full.jpg'];record['kind']='layout';record['sameAsWorkspacePDF']=hashlib.sha256(next(root.glob('*.pdf')).read_bytes()).hexdigest()==record['sha256']
   else:
    record['kind']='measurement scan'
    for i,page in enumerate(d):
     filename=Path(name).stem+'-page-'+str(i+1)+'.jpg'
     pix=page.get_pixmap(matrix=fitz.Matrix(2.5,2.5),alpha=False);pix.save(out/filename)
     record['previews'].append('/source-review/'+filename)
  records.append(record)
(root/'public/source-manifest.json').write_text(json.dumps(records,indent=2))
print('Catalogued',len(records),'documents;',sum(len(r['previews']) for r in records),'review pages/images')
