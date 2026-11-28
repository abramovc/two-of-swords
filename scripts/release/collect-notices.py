"""Collect exact installed notices and lock metadata; does not assert legal clearance.
Run after npm ci; optional --python-site selects an isolated requirements installation.
Absent optional-platform packages stay explicit gaps. No service/environment reads.
"""
import argparse, hashlib, json, re
from pathlib import Path
parser=argparse.ArgumentParser();parser.add_argument('--python-site');args=parser.parse_args()
root=Path(__file__).resolve().parents[2];out=root/'docs/third-party';out.mkdir(exist_ok=True)
notices=out/'notices';notices.mkdir(exist_ok=True)
def collect(base,paths):
 result=[]
 for p in sorted(set(paths)):
  if not p.is_file() or p.is_symlink():continue
  data=p.read_bytes();sha=hashlib.sha256(data).hexdigest();dest=notices/(sha+'.txt');dest.write_bytes(data)
  result.append({'sourcePath':str(p.relative_to(base)),'sha256':sha,'notice':'notices/'+dest.name})
 return result
lock=json.loads((root/'package-lock.json').read_text());records=[]
for path,meta in lock['packages'].items():
 if not path:continue
 base=root/path;installed=(base/'package.json').exists()
 paths=[]
 if installed:
  paths=[p for p in base.iterdir() if (re.match(r'^(licen[sc]e|copying|notice|copyright)([.\-_]|$)',p.name,re.I) or re.match(r'^third[._ -]?party[._ -]?notices?(?:text)?(?:\.|$)',p.name,re.I))]
  for name in ['licenses','license','LICENSES']:
   if (base/name).is_dir():paths.extend((base/name).rglob('*'))
  if path.startswith('node_modules/@img/sharp-libvips'):paths.append(base/'README.md')
 records.append({'packagePath':path,'version':meta.get('version'),'licenseDeclared':meta.get('license'),
  'resolved':meta.get('resolved'),'integrity':meta.get('integrity'),'dev':meta.get('dev',False),
  'optional':meta.get('optional',False),'installedForCollection':installed,'notices':collect(base,paths)})
(out/'npm-inventory.json').write_text(json.dumps({'lockfileSha256':hashlib.sha256((root/'package-lock.json').read_bytes()).hexdigest(),'scope':'All locked npm packages; notices from locally installed packages, not an all-platform binary clearance.','packages':records},indent=2)+'\n')
if args.python_site:
 site=Path(args.python_site);records=[]
 from email.parser import Parser
 for dist in sorted(site.glob('*.dist-info')):
  meta=Parser().parsestr((dist/'METADATA').read_text());name=meta['Name']
  if name.lower() in ['pip','setuptools']:continue
  paths=[p for p in dist.rglob('*') if p.is_file() and re.search(r'license|licence|copying|notice|copyright',str(p.relative_to(dist)),re.I)]
  if name.lower()=='reportlab':paths.extend((site/'reportlab/fonts').glob('*license*'));paths.extend((site/'reportlab/fonts').glob('*copying*'));paths.append(site/'reportlab/fonts/00readme.txt')
  records.append({'name':name,'version':meta['Version'],'licenseDeclared':meta['License-Expression'] or meta['License'],'requires':meta.get_all('Requires-Dist',[]),'notices':collect(site,paths)})
 (out/'python-inventory.json').write_text(json.dumps({'scope':'Observed isolated Python 3.12 install; requirements pin direct packages only. This is not a portable transitive lock.','packages':records},indent=2)+'\n')
print('Notice inventories collected; inspect explicit coverage gaps before artifact distribution.')
