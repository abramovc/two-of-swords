"""Export a tracked checkpoint to a NEW local-only repository, excluding private audit records.
No remote operations. Rights/publication blockers remain; this is not a public release.
"""
import argparse, io, json, os, subprocess, tarfile
from pathlib import Path
parser=argparse.ArgumentParser();parser.add_argument('--source',required=True);parser.add_argument('--destination',required=True);args=parser.parse_args()
root=Path(__file__).resolve().parents[2];dest=Path(args.destination).resolve()
if dest.exists():raise SystemExit('Destination already exists; refusing overwrite')
sha=subprocess.check_output(['git','rev-parse',args.source+'^{commit}'],cwd=root,text=True).strip()
excluded={'docs/development-installation.md','docs/release-preparation-private.md',
 'assets/pdf-templates/fiserv/fiserv-citizens-mpa-v2905-2026.pdf',
 'assets/legal-resources/fiserv/fiserv-program-guide-gencp-kb-2907-pg-07.01.26.pdf'}
archive=subprocess.check_output(['git','archive',sha],cwd=root)
dest.mkdir(parents=True,mode=0o700)
with tarfile.open(fileobj=io.BytesIO(archive)) as tf:
 for member in tf.getmembers():
  if member.name in excluded:continue
  if member.issym() or member.islnk() or member.name.startswith('/') or '..' in Path(member.name).parts:raise SystemExit('Unsafe archive member')
  target=dest/member.name
  if member.isdir():target.mkdir(parents=True,exist_ok=True);continue
  if not member.isfile():raise SystemExit('Unsupported archive member')
  target.parent.mkdir(parents=True,exist_ok=True)
  target.write_bytes(tf.extractfile(member).read())
  target.chmod(0o755 if member.mode & 0o111 else 0o644)
env={**os.environ,'GIT_CONFIG_GLOBAL':os.devnull,'GIT_CONFIG_SYSTEM':os.devnull,'GIT_AUTHOR_NAME':'Two of Swords release preparation','GIT_AUTHOR_EMAIL':'release@example.invalid','GIT_COMMITTER_NAME':'Two of Swords release preparation','GIT_COMMITTER_EMAIL':'release@example.invalid','GIT_AUTHOR_DATE':'2026-11-27T00:00:00Z','GIT_COMMITTER_DATE':'2026-11-27T00:00:00Z'}
for key in ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES']:env.pop(key,None)
def git(*cmd):return subprocess.check_output(['git',*cmd],cwd=dest,env=env,text=True).strip()
git('init','--initial-branch=main');git('config','core.logAllRefUpdates','false');git('add','--all');git('commit','-m','Prepare sanitized standalone release candidate')
print(json.dumps({'source':sha,'commit':git('rev-parse','HEAD'),'tree':git('rev-parse','HEAD^{tree}'),'excluded':sorted(excluded),'remoteCount':len(git('remote').splitlines()),'commitCount':int(git('rev-list','--count','--all'))},indent=2))
