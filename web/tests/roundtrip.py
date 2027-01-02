import json,urllib.request,urllib.error,uuid,http.cookiejar,concurrent.futures
from pathlib import Path
import re
recording=re.search(r'export const recording = "([\w-]+)"', (Path(__file__).parents[1]/'src/cues.ts').read_text()).group(1)
origin='http://127.0.0.1:5197'
def uid():return uuid.uuid4().hex
logins={}
class Player:
 def __init__(self,name):
  known=name in logins
  self.name,secret=logins.setdefault(name,(uid()[:4],uid()))
  self.tab=uid()
  self.csrf=''
  self.client=urllib.request.build_opener(urllib.request.ProxyHandler({}),urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
  self.sync()
  self.act('login' if known else 'register',Name=self.name,Pass=secret,Key='invite-fixture-only')
  self.sync()
 def req(self,path,data=None,exp=200):
  q=urllib.request.Request('http://127.0.0.1:18181/api/v1/'+path, None if data is None else json.dumps(data).encode(),{'Origin':origin,'Content-Type':'application/json','X-CSRF':self.csrf,'X-Tab':self.tab})
  try:r=self.client.open(q,timeout=7)
  except urllib.error.HTTPError as e:r=e
  res=json.load(r)
  assert r.status==exp,(r.status,path,res.get('Error') if isinstance(res,dict) else '?')
  return res
 def sync(self):
  data=self.req('view');self.csrf=data['CSRF'];self.v=data['View'];self.rooms=data.get('Hall',{}).get('Rooms',[]);return self.v
 def act(self,kind,exp=200,**kw):
  r=self.sync() or {}
  return self.req('action',dict(Kind=kind,Op=uid(),Game=r.get('Game',0),Stage=r.get('Stage',0),Rev=r.get('Rev',0),Room=r.get('ID',''),**kw),exp)
 def peek(self,exp=200):
  r=self.sync()
  return self.req('peek',dict(Room=r['ID'],Stage=r['Stage']),exp)
def many(players,kind,**kw):
 with concurrent.futures.ThreadPoolExecutor(max_workers=8) as executor:
  list(executor.map(lambda p:p.act(kind,**kw),players))
for mode in ['early','normal','live-close','live-abort']:
 players=[Player(f'测试{i+1}') for i in range(8)]
 host=players[0];pw=uid()
 host.act('create',Key='local-fixture-only',Pass=pw,Name=host.name,Config=dict(N=8,RoleVariety=mode=='normal',First=1,Early=True,Lady=True,Twins=True,Morgana=True,Assassin=mode=='normal',Percy=True))
 code=host.sync()['Code']
 for p in players[1:]:p.act('join',Name=p.name,Code=code,Pass=pw)
 host.act('swap',Seat=2,Other=4);players[1],players[3]=players[3],players[1]
 many(players,'ready',Value=True);host.act('start')
 host.act('watchMode',Value=True)
 watchers=[Player("旁观甲"),Player("旁观乙")]
 for w in watchers:
  w.act('watch',Name=w.name,Pass=pw,Code=code)
  v=w.sync()
  assert v['Spectating'] and not v['Me'] and not v['Invite'] and not v['Code']
  assert not v.get('Checks') and not v.get('Votes') and len(v['Members'])==8
  w.peek(exp=403)
  w.req('peek',dict(Room=v['ID'],Kind=recording,CacheID='a'*32),403)
  w.act('deal',exp=409)
  w.act('close',exp=409,Code=code[-2:])
 host.act('watchCode',exp=409,Value=True)
 roles=[p.peek() for p in players]
 assert all([m['Role'] for m in w.sync()['Members']]==[s['Role'] for s in roles] for w in watchers)
 assert all(not m.get("Role") for m in host.sync()["Members"])
 assert sum(r["Assassin"] for r in roles)==1
 assert not host.sync()['Plan']
 players[1].act('close',exp=409,Code=code[-2:])
 host.act('leave',exp=409)
 players[1].act('leave',exp=409)
 players[1].act('logout',exp=409)
 many(players,'deal')
 if mode=='live-abort':
  r=host.sync()
  players[r['Leader']-1].act('propose',Team=list(range(1,r['Sizes'][0]+1)))
  vote=host.sync()
  assert vote['Phase']=='vote' and not vote['Paused']
  watchers[0].act('abort',exp=409)
  players[1].act('abort',exp=409)
  players[1].act('vote',Value=True)
  host.req('action',dict(Kind='abort',Op=uid(),Room=r['ID'],Stage=vote['Stage'],Rev=vote['Rev']),409)
  assert host.sync()['Count']==1
  host.act('abort')
  for p in players+watchers:
   v=p.sync()
   assert v['ID']==r['ID'] and v['Phase']=='lobby' and v['Locked'] and not v['Paused']
   assert not v['Winner'] and not v['History'] and not v['Count']
   assert len(v['Members'])==8 and len(v['Spectators'])==2
   assert all(not m.get('Role') and not m['Ready'] for m in v['Members'])
  assert host.v['Code']==code and host.v['Invite']==r['Invite'] and host.v['Config']==r['Config']
  host.peek(exp=403)
  host.req('peek',dict(Room=r['ID'],Stage=vote['Stage']),403)
  host.act('start',exp=409)
  many(players,'ready',Value=True);host.act('start')
  assert all(p.sync()['Game']==r['Game']+1 and p.v['Phase']=='deal' for p in players+watchers)
  host.act('close',Code=code[-2:])
  print(mode,'partial ballot cleared, stale request rejected, 8 seats and 2 spectators retained for redeal OK')
  continue
 if mode=='live-close':
  r=host.sync()
  assert r['Phase']=='propose' and not r['Paused'] and r['Invite']
  host.act('close',Code=code[-2:])
  assert all(p.sync() is None for p in players+watchers)
  for entry in [code,r['Invite']]:
   players[1].act('join',exp=403,Name=players[1].name,Code=entry,Pass=pw)
  host.req('peek',dict(Room=r['ID'],Stage=r['Stage']),403)
  print(mode,'8 players and 2 spectators released, both entries and private access expired OK')
  continue
 q=0
 while (r:=host.sync())['Phase']!='result':
  phase=r['Phase']
  if phase=='propose':
   q+=1
   assert q<=5
   leader=players[r['Leader']-1];count=r['Sizes'][q-1]
   allowed=[i+1 for i,p in enumerate(players) if not p.peek()['Red']]
   team=allowed[:count];leader.act('propose',Team=team)
   for p in players[:-1]:p.act('vote',Value=True)
   watchers[0].act('vote',exp=409,Value=True)
   before=watchers[0].sync()
   assert len(before['History'] or [])==q-1 and before['Count']==7
   players[-1].act('vote',Value=True)
   if q==1:
    old=players[2]
    second=Player(next(k for k,v in logins.items() if v[0]==old.name))
    mine=next(room for room in second.rooms if room['Mine'])
    assert mine['MySeat']==3 and not mine['Watching']
    second.act('switchDevice',Code=code,Key=mine['Transfer'],Seat=3)
    assert old.sync() is None
    old.req('peek',dict(Room=r['ID'],Kind=recording,CacheID='a'*32),401)
    assert second.peek()['Role']==roles[2]['Role']
    players[2]=second
   players[team[0]-1].act("mission",exp=409,Value=False)
   many([players[n-1] for n in team],'mission',Value=True)
  elif phase=='lady':
   lady=players[r['Lady']-1]
   target=next(i for i in range(1,9) if i not in r['Holders'])
   lady.act('lady',Seat=target)
   assert lady.peek()['Checks'][-1]['To']==target and not players[target-1].peek()['Checks']
   lady.act('read')
  elif phase=='early':
   if mode=='normal':many(players,'early')
   else:players[next(i for i,v in enumerate(roles) if v['Assassin'])].act('early',Value=True)
  elif phase=='kill':
   players[r['Assailant']-1].act('kill',Seat=next(i+1 for i,v in enumerate(roles) if v['Role']=='梅林'))
  else:raise Exception(phase)
 assert q==(2 if mode=='early' else 3) and r['Winner']=='红'
 assert all(x['Role'] for x in r['Members'])
 assert all(w.sync()['Winner']==r['Winner'] for w in watchers)
 host.act('removeSpectator',Name=watchers[0].name)
 assert watchers[0].sync() is None
 watchers[0].act('recover',exp=409,Code=code,Pass=pw,Name=players[2].name)
 if mode=='normal':
  many(players[1:],'nextReady',Value=True)
  v=host.sync()
  assert v['Phase']=='result' and v['Config']['RoleVariety']
  players[1].act('rematch',exp=409)
  watchers[1].act('rematch',exp=409)
  cmd=dict(Kind='rematch',Stage=v['Stage'],Room=v['ID'],Game=v['Game'],Rev=v['Rev'],Op=uid())
  with concurrent.futures.ThreadPoolExecutor(max_workers=8) as executor:
   list(executor.map(lambda _:host.req('action',cmd),range(8)))
  host.req('action',dict(cmd,Op=uid()),409)
  host.req('peek',dict(Room=v['ID'],Stage=v['Stage']),403)
  for p in players+[watchers[1]]:
   state=p.sync()
   assert state['Phase']=='deal' and state['Game']==v['Game']+1 and state['Rev']==v['Rev']+1
   assert state['Config']==v['Config'] and not state['History'] and not state['Winner']
   assert all(not m.get('NextReady') for m in state['Members'])
  assert not any(p.peek()['Checks'] for p in players)
  assert sorted(p.peek()['Role'] for p in players)==sorted(v['Role'] for v in roles)
 else:
  reader=players[r['Holders'][0]-1]
  old=reader.peek()['Checks'][-1]
  host.act('again');assert not host.sync()['History']
  v=reader.sync()
  req=dict(Kind='lastCheck',Room=v['ID'],Game=v['Game'],Stage=v['Stage'])
  snapshot=reader.req('peek',req)['LastCheck']
  assert all(snapshot[k]==val for k,val in old.items())
  assert snapshot['Name']==players[old['To']-1].name
  players[old['To']-1].req('peek',req,403)
  watchers[1].req('peek',req,403)
 host.act('close',Code=code[-2:])
 assert all(p.sync() is None for p in players+watchers)
 print(mode,q,'quests, seat recovery, private check, assassination, rematch, close OK')
