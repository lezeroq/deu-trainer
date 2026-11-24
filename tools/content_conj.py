import re
PER=['ich','du','er','wir','ihr','sie']
# base irregular verbs: du, er (present), participle, imperative du, preterite list (optional)
IRR={
 'sein':dict(pres=['bin','bist','ist','sind','seid','sind'],part='gewesen',imp=['sei','seid'],pret=['war','warst','waren','wart'],extra=['wäre','wärst','wären','wärt']),
 'haben':dict(pres=['habe','hast','hat','haben','habt','haben'],part='gehabt',imp=['hab','habt'],pret=['hatte','hattest','hatten','hattet'],extra=['hätte','hättest','hätten','hättet']),
 'wissen':dict(pres=['weiß','weißt','weiß','wissen','wisst','wissen'],part='gewusst',imp=['wisse','wisst'],pret=['wusste','wusstest','wussten','wusstet']),
 'können':dict(pres=['kann','kannst','kann','können','könnt','können'],part='gekonnt',imp=[],pret=['konnte','konntest','konnten','konntet'],extra=['könnte','könntest','könnten','könntet']),
 'müssen':dict(pres=['muss','musst','muss','müssen','müsst','müssen'],part='gemusst',imp=[],pret=['musste','musstest','mussten','musstet']),
 'wollen':dict(pres=['will','willst','will','wollen','wollt','wollen'],part='gewollt',imp=[],pret=['wollte','wolltest','wollten','wolltet']),
 'sollen':dict(pres=['soll','sollst','soll','sollen','sollt','sollen'],part='gesollt',imp=[],pret=['sollte','solltest','sollten','solltet']),
 'dürfen':dict(pres=['darf','darfst','darf','dürfen','dürft','dürfen'],part='gedurft',imp=[],pret=['durfte','durftest','durften','durftet']),
 'mögen':dict(pres=['mag','magst','mag','mögen','mögt','mögen'],part='gemocht',imp=[],pret=['mochte','mochtest','mochten','mochtet']),
 'möchten':dict(pres=['möchte','möchtest','möchte','möchten','möchtet','möchten'],part=None,imp=[],pret=[]),
 'tun':dict(pres=['tue','tust','tut','tun','tut','tun'],part='getan',imp=['tu','tut']),
 'gehen':dict(part='gegangen',imp=['geh','geht']),
 'heißen':dict(part='geheißen',imp=['heiß','heißt']),
 'stehen':dict(part='gestanden'),
 'kommen':dict(part='gekommen'),
 'sprechen':dict(du='sprichst',er='spricht',part='gesprochen',imp=['sprich','sprecht']),
 'fahren':dict(du='fährst',er='fährt',part='gefahren',imp=['fahr','fahrt']),
 'schreiben':dict(part='geschrieben'),
 'essen':dict(du='isst',er='isst',part='gegessen',imp=['iss','esst']),
 'lesen':dict(du='liest',er='liest',part='gelesen',imp=['lies','lest']),
 'beginnen':dict(part='begonnen'),
 'bleiben':dict(part='geblieben'),
 'schlafen':dict(du='schläfst',er='schläft',part='geschlafen',imp=['schlaf','schlaft']),
 'trinken':dict(part='getrunken'),
 'nehmen':dict(du='nimmst',er='nimmt',part='genommen',imp=['nimm','nehmt']),
 'bringen':dict(part='gebracht'),
 'finden':dict(part='gefunden'),
 'schließen':dict(part='geschlossen'),
 'liegen':dict(part='gelegen'),
 'geben':dict(du='gibst',er='gibt',part='gegeben',imp=['gib','gebt']),
 'sehen':dict(du='siehst',er='sieht',part='gesehen',imp=['sieh','seht']),
 'schneiden':dict(part='geschnitten'),
 'waschen':dict(du='wäschst',er='wäscht',part='gewaschen',imp=['wasch','wascht']),
 'helfen':dict(du='hilfst',er='hilft',part='geholfen',imp=['hilf','helft']),
 'treffen':dict(du='triffst',er='trifft',part='getroffen',imp=['triff','trefft']),
 'denken':dict(part='gedacht'),
 'kennen':dict(part='gekannt'),
 'laden':dict(du='lädst',er='lädt',part='geladen',imp=['lad','ladet']),
 'fangen':dict(du='fängst',er='fängt',part='gefangen',imp=['fang','fangt']),
 'rufen':dict(part='gerufen'),
 'backen':dict(du='bäckst',er='bäckt',part='gebacken',imp=['back','backt']),
 'gefallen':dict(du='gefällst',er='gefällt',part='gefallen',imp=['gefall','gefallt']),
 'vergessen':dict(du='vergisst',er='vergisst',part='vergessen',imp=['vergiss','vergesst']),
 'tragen':dict(du='trägst',er='trägt',part='getragen',imp=['trag','tragt']),
 'halten':dict(du='hältst',er='hält',part='gehalten',imp=['halt','haltet']),
 'laufen':dict(du='läufst',er='läuft',part='gelaufen',imp=['lauf','lauft']),
 'fliegen':dict(part='geflogen'),
 'empfehlen':dict(du='empfiehlst',er='empfiehlt',part='empfohlen',imp=['empfiehl','empfehlt']),
 'bitten':dict(part='gebeten'),
 'bieten':dict(part='geboten'),
 'verlieren':dict(part='verloren'),
 'gewinnen':dict(part='gewonnen'),
 'hängen':dict(part='gehangen'),
 'brechen':dict(du='brichst',er='bricht',part='gebrochen',imp=['brich','brecht']),
 'heben':dict(part='gehoben'),
 'ziehen':dict(part='gezogen'),
 'steigen':dict(part='gestiegen'),
 'scheinen':dict(part='geschienen'),
 'schwimmen':dict(part='geschwommen'),
 'klingen':dict(part='geklungen'),
 'riechen':dict(part='gerochen'),
 'sitzen':dict(part='gesessen'),
 'senden':dict(part='gesendet'),
 'verstehen':dict(part='verstanden'),
 'versprechen':dict(du='versprichst',er='verspricht',part='versprochen',imp=['versprich','versprecht']),
 'verschreiben':dict(part='verschrieben'),
 'schaffen':dict(part='geschafft'),
}
SEP=['ab','an','auf','aus','bei','ein','fern','her','hin','los','mit','nach','vor','weg','weiter','zu','zurück','zusammen','dabei','hoch','herunter','um','vorbei','fertig','rein','raus','wieder','dazu','statt','teil','kennen','hinzu','aus']
SEPV={'zusammenwohnen','vorstellen','aussehen','hingehen','einkaufen','aufstehen','fernsehen','mitnehmen','mitgehen','mitkommen','einladen','aufschreiben','anfangen','aufräumen','anrufen','mitbringen','abholen','zurückkommen','kennenlernen','ankommen','losmüssen','weiterfeiern','annehmen','absagen','reinkommen','vorbeikommen','ansehen','losfahren','mitmüssen','ablehnen','anbieten','stattfinden','wiederkommen','hochladen','herunterladen','auswählen','eingeben','hinzufügen','dabeihaben','ausdrucken','fertigmachen','einräumen','einschalten','rausbringen','aufhängen','ausräumen','zurückrufen','teilnehmen','hinwollen','nachfragen','weiterfahren','aufpassen','anziehen','ausruhen','abnehmen','anmelden','zusammendrücken','umziehen','anprobieren','dazuschreiben','abfahren','einsteigen','umsteigen','aussteigen','wegkönnen','losgehen','anschauen','aussprechen','vorbereiten'}
INSEP=('be','ge','er','ver','zer','ent','emp','miss')
def needs_e(stem):
    if stem[-1] in 'dt': return True
    if stem[-1] in 'mn' and len(stem)>1 and stem[-2] not in 'aeiouäöüylrhmn': return True
    return False
def sep_split(inf):
    if inf not in SEPV: return None,inf
    for p in sorted(SEP,key=len,reverse=True):
        if inf.startswith(p) and len(inf)>len(p)+2:
            return p,inf[len(p):]
    raise Exception(inf)
def regular_pres(inf):
    stem=inf[:-2] if inf.endswith('en') else inf[:-1]
    e='e' if needs_e(stem) else ''
    if inf.endswith('eln'):
        ich=stem[:-2]+'le' ; stem2=stem
    elif inf.endswith('ern'):
        ich=stem+'e'; stem2=stem
    else: ich=stem+'e'; stem2=stem
    if stem[-1] in 'sßxz': du=stem+'t'
    else: du=stem+e+'st'
    er=stem+e+'t'
    return [ich,du,er,inf,er,inf], stem+('e' if e else '')
def conj(inf):
    pre,base=sep_split(inf)
    out=[]
    # find irregular entry
    ent=IRR.get(base)
    prefix_insep=None
    if ent is None and pre is None:
        pass
    key=base
    if ent is None:
        for p in INSEP:
            if base.startswith(p) and base[len(p):] in IRR:
                ent=IRR[base[len(p):]]; prefix_insep=p; break
    if base in IRR and base in ('verstehen','versprechen','verschreiben','vergessen','verlieren','gewinnen','empfehlen','gefallen','beginnen','schaffen'):
        prefix_insep=None
    if ent is None:
        pres,imp=regular_pres(base)
        stem=base[:-2] if base.endswith('en') else base[:-1]
        insep = base.startswith(INSEP) or base.endswith('ieren') or base in ('wiederholen','übersetzen','unterrichten','interviewen','trainieren','beachten','erlauben')
        if base.endswith('ieren') or base.startswith(INSEP) or base in ('wiederholen','übersetzen','unterrichten','interviewen'):
            part=stem+('et' if needs_e(stem) else 't')
        else:
            part='ge'+stem+('et' if needs_e(stem) else 't')
        if base in ('beachten',): part='beachtet'
        imps=[imp if not base.endswith('ern') and not base.endswith('eln') else imp, pres[2]]
        if base.endswith('eln'): imps=[pres[0],pres[2]]
        pret=[]; extra=[]
    else:
        stem=base[:-2] if base.endswith('en') else base[:-1]
        if 'pres' in ent: pres=list(ent['pres'])
        else:
            pres,_=regular_pres(base)
            if 'du' in ent: pres[1]=ent['du']
            if 'er' in ent: pres[2]=ent['er']; pres[4]=regular_pres(base)[0][4]
        part=ent.get('part'); imps=ent.get('imp') or ([regular_pres(base)[1],regular_pres(base)[0][4]] if 'part' in ent and 'imp' not in ent else [])
        pret=ent.get('pret',[]); extra=ent.get('extra',[])
        if prefix_insep:
            pres=[prefix_insep+p if False else p for p in pres]
            # recompute with prefix
            full=inf
            pr,impd=regular_pres(full)
            pres=[ent['pres'][i] if 'pres' in ent else None for i in range(6)] if 'pres' in ent else pr
            if 'du' in ent: pres=[prefix_insep+pres[0] if False else pres[0],prefix_insep+ent['du'] if not ent['du'].startswith(prefix_insep) else ent['du'],prefix_insep+ent['er'] if not ent['er'].startswith(prefix_insep) else ent['er'],pres[3],pres[4],pres[5]]
            part=part[2:] if part.startswith('ge') else part
            part=prefix_insep+part
            imps=[ (prefix_insep+i if not i.startswith(prefix_insep) else i) for i in (ent.get('imp') or [])] or [impd,pr[4]]
            pret=[]; extra=[]
    if pre and base in ('müssen','wollen','können','sollen','dürfen'):
        return [inf]+pres+[pre]+pret
    if pre:
        part=(pre+part) if part else None
        zu=pre+'zu'+base
    else: zu=None
    forms=[inf]+pres+imps+([part] if part else [])+pret+extra
    if pre: forms+= [pre]+([zu] if zu else [])
    seen=[];[seen.append(f) for f in forms if f and f not in seen]
    return seen
if __name__=='__main__':
    import json,sys
    for v in sys.argv[1:]: print(v,conj(v))
