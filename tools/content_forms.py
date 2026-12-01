"""Writes data/forms.json (every form of every word an A1 sentence may contain) and data/adjectives.json (the ids
of words that take adjective endings) from data/words.json and data/conj.json.

Usage: python3 tools/content_forms.py   (the validators and the build read the two files)
"""
import json,re,sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from content_conj import conj
DATA = Path(__file__).resolve().parent.parent / 'data'
ws=json.load(open(DATA / 'words.json'))
CONJ=json.load(open(DATA / 'conj.json'))
N_DECL=set('Herr Student Tourist Journalist Architekt Patient Kollege Kunde Praktikant Polizist Mensch Nachbar Fotograf Arbeitskollege Ticketautomat Geldautomat'.split())
def vowel_groups(s): return len(re.findall(r'[aeiouäöüy]+',s.lower()))
def noun_forms(x):
    a=x['answer']; f=[a]
    arts=x['articles']
    if ' ' in a:
        if x['plural']:
            for p in re.split(r'/',re.sub(r'\(|\)','/',x['plural'])): 
                p=p.strip()
                if p: f.append(p)
        return f
    pls=[]
    if x['plural']:
        for p in re.sub(r'[()]','/',x['plural']).split('/'):
            p=p.strip()
            if p: pls.append(p)
    for p in pls:
        f.append(p)
        if p.endswith(('e','er','el')): f.append(p+'n')
    # genitive for m/n
    if a in N_DECL:
        if a=='Herr': f.append('Herrn')
        if a=='Doktor': pass
    elif ('der' in arts or 'das' in arts):
        if a.endswith(('s','ß','x','z')): f.append(a+'es')
        elif a.endswith('sch') or a.endswith('st') : f+= [a+'s',a+'es']
        elif vowel_groups(a)==1: f+=[a+'s',a+'es']
        else: f.append(a+'s')
    if a=='Name': f=[t for t in f if t!='Names']+['Namens']
    if a=='Bus': f=[t for t in f if t!='Buses']+['Busses']
    fem=x['feminine']
    if fem:
        m=re.match(r'die (\w+)',fem)
        w=m.group(1)
        f.append(w)
        if w.endswith('in'): f.append(w+'nen')
        elif w.endswith('frau'): f.append(w+'en')
    if a in ('Deutsche','Erwachsene','Ermäßigte','Fortgeschrittene'):
        f+= [a+'n',a+'r',a+'s']
    f=[t for t in f if not (a.endswith('e') and t==a+'es')]
    seen=[]; [seen.append(i) for i in f if i not in seen]
    return seen
SPV={ # phrase id -> (verb, extras)
'w0150':('sein','von Beruf;Beruf;von'),'w0171':('machen','beruflich'),'w0234':('machen','etwas;gern;gerne'),'w0237':('machen','gern;gerne'),
'w0255':('fahren','Ski'),'w0326':('tun','leid'),'w0449':('haben','Lust'),'w0587':('sein','satt'),'w0603':('sein','viel los;viel;los'),
'w0612':('spielen','Klavier'),'w0620':('gehen','spazieren'),'w0651':('machen','Spaß'),'w0654':('spielen','Violine'),'w0681':('haben','frei'),
'w0720':('sein','dabei'),'w0788':('geben','Konzert;ein Konzert'),'w0793':('geben','Bescheid'),'w0917':('fahren','Rad'),'w0951':('haben','Spaß'),
'w1064':('spielen','Gitarre'),'w1165':('sein','los'),'w1204':('sein','da'),'w1366':('sein','her'),'w1496':('tun','weh'),'w1516':('sein','aus'),
'w1520':('sagen','Bescheid'),'w1524':('fahren','Fahrrad'),'w1525':('fahren','Snowboard'),'w1578':('spielen','Fußball'),'w1703':('haben','Recht'),'w1898':('fahren','Schlitten')}
D={
 'w0002':'ich mich mir','w0010':'du dich dir','w0124':'er ihn ihm sich','w0125':'sie sich','w0105':'es sich','w0236':'wir uns','w0279':'ihr euch','w0077':'Sie sich','w1475':'ihnen Ihnen',
 'w0009':'mein meine meinen meinem meiner meines','w0030':'dein deine deinen deinem deiner deines','w0619':'sein seine seinen seinem seiner seines',
 'w0461':'unser unsere unseren unserem unserer unseres','w0776':'euer eure euren eurem eurer eures','w0798':'ihr ihre ihren ihrem ihrer ihres','w0085':'Ihr Ihre Ihren Ihrem Ihrer Ihres',
 'w0309':'kein keine keinen keinem keiner keines','w0191':'der','w1973':'die','w1974':'das','w0365':'den dem des','w0155':'ein eine','w0367':'einen einem einer eines eins',
 'w0249':'dieser diese dieses diesen diesem dies','w0028':'welcher welche welches welchen welchem','w0638':'jeder jede jedes jeden jedem','w0578':'beide beiden beides',
 'w0464':'alle allen aller','w0256':'viele vielen vieler','w1563':'manche manchen mancher manches manchem','w0835':'andere anderen anderer anderes anderem',
 'w0278':'liebe lieber liebes lieben liebem','w0260':'nächste nächsten nächster nächstes nächstem','w0304':'erste ersten erster erstes erstem','w0305':'zweite zweiten zweiter zweites zweitem',
 'w0306':'dritte dritten dritter drittes drittem','w1683':'vierte vierten vierter viertes viertem','w1440':'siebte siebten siebter siebtes siebtem','w1441':'dreizehnte dreizehnten dreizehnter dreizehntes dreizehntem',
 'w1442':'siebenundzwanzigste siebenundzwanzigsten siebenundzwanzigster siebenundzwanzigstes siebenundzwanzigstem','w0585':'letzte letzten letzter letztes letztem','w1352':'besondere besonderen besonderer besonderes besonderem',
 'w1492':'halbe halben halber halbes halbem','w0802':'jemand jemanden jemandem','w1361':'niemand niemanden niemandem','w0233':'gern gerne','w0590':'lieber liebsten',
 'w0027':'in im ins','w0092':'an am ans','w0521':'auf aufs','w0164':'zu zum zur','w0076':'von vom','w0158':'bei beim','w0175':'für fürs','w0283':'um ums','w1426':'durch durchs',
 'w0117':None,'w0584':'lecker','w0482':'hoch hohe hohen hoher hohes hohem höher höchst','w0007':'gut besser best','w0362':'groß größer größt','w0147':'alt älter ältest','w0990':'jung jünger jüngst',
 'w0169':'kurz kürzer','w0463':'lang länger','w0396':'warm wärmer','w0395':'kalt kälter','w0832':'dunkel dunkle dunklen dunkler dunkles dunklem','w0876':'teuer teure teuren teurer teures teurem',
 'w0615':'viel vieles','w0586':'mehr','w0153':'wenig weniger','w0018':'Deutsch deutsch','w0051':'Japanisch japanisch','w0547':'nachher','w0201':None,
 'w0017':None,'w1147':'man','w0334':'Ex','w0992':'mal','w0451':'mal','w1021':'folgend','w1141':None,
 'w0695':'vom bis','w0012':'wer','w1367':'wem','w1369':'wen','w0170':'was','w0021':'wie','w0022':'woher','w0025':'wo','w0247':'wann','w0499':'warum','w1781':'wohin','w0497':'wie lange','w0570':'wie viel','w0438':'wie spät',
}
A=set('''0007 0147 0148 0159 0161 0169 0202 0203 0204 0205 0206 0207 0208 0211 0216 0220 0246 0286 0302 0313 0325 0348 0356 0362 0363 0395 0396 0433 0463 0467 0482 0508 0581 0584 0593 0607 0624 0643 0648 0662 0664 0669 0731 0741 0749 0750 0784 0811 0820 0822 0824 0827 0830 0832 0847 0848 0854 0855 0859 0860 0864 0867 0868 0875 0876 0877 0878 0890 0894 0898 0901 0909 0930 0935 0942 0987 0990 0996 1001 1005 1021 1066 1068 1070 1071 1072 1129 1146 1148 1149 1182 1183 1184 1209 1211 1256 1264 1294 1304 1315 1357 1389 1391 1410 1412 1415 1417 1453 1478 1500 1504 1506 1570 1572 1601 1632 1645 1717 1718 1719 1739 1742 1743 1750 1774 1807 1848 1876 1880 1883 1887 1894 1911 1917 1918 1925 1930 1931 1953 0984 0604 0263 0307 0089 0088 0128 0712 1312 1313 0419 0153 0875 0348 1360'''.split())
A.discard('1360')
out={};adj=[]
for x in ws:
    i=x['id']; pos=x['pos']; a=x['answer']
    if i in SPV:
        v,ex=SPV[i]; f=conj(v)+ex.split(';')+[a]
    elif i in D and D[i] and pos!='verb':
        f=D[i].split(); 
        if a not in f: f.insert(0,a)
        if i in ('w0278','w0585','w0304','w0305','w0306','w1683','w1440','w1441','w1442','w1352','w1492','w1563','w0835','w0260','w0028','w0365','w0367'): 
            f=[w for w in f if w!=a]
    elif pos=='noun': f=noun_forms(x)
    elif pos=='verb':
        if i=='w1527': f=['gebrochen']
        else: f=conj(a)
        if i=='w1327': f.append('aufgehängt')
        if i=='w1867': f.append('gehängt')
    else: f=[a]
    if i in CONJ: f+= [t for form in CONJ[i].values() for t in form.split()]
    seen=[]; [seen.append(t) for t in f if t not in seen]
    out[i]=seen
    if i[1:] in A: adj.append(i)
json.dump(out,open(DATA / 'forms.json','w'),ensure_ascii=False,indent=0)
json.dump(sorted(adj),open(DATA / 'adjectives.json','w'))
print(len(out),len(adj))
