
(()=>{
const words=[
["La magie de Noël se cache dans les petits bonheurs.","Accorde-toi un moment avec ta boisson préférée."],
["La douceur est un cadeau que tu peux t'offrir chaque jour.","Choisis une petite attention rien que pour toi."],
["Chaque sourire ajoute une lumière aux fêtes.","Partage un mot chaleureux avec quelqu'un."],
["Ton cœur mérite une place au coin du feu.","Installe-toi confortablement pour un instant cosy."],
["Les petits gestes ont parfois la chaleur des grands cadeaux.","Offre un compliment sincère."],
["Aujourd'hui est une belle occasion de savourer l'instant.","Observe les lumières de Noël autour de toi."],
["Il y a mille façons de faire pétiller une journée.","Écoute une chanson qui te donne le sourire."],
["La tendresse rend les moments ordinaires précieux.","Prépare-toi un goûter gourmand."],
["L'espoir ressemble à une petite étoile qui scintille.","Imagine une jolie chose que tu aimerais découvrir."],
["La générosité commence par une pensée chaleureuse.","Envoie un petit message affectueux."],
["Le bonheur aime aussi les choses toutes simples.","Savoure le parfum d'une gourmandise de Noël."],
["Une journée douce est un merveilleux cadeau.","Réserve quelques minutes à une activité que tu aimes."],
["Ton authenticité est une jolie lumière.","Porte quelque chose dans lequel tu te sens bien."],
["Les rêves donnent des couleurs à l'hiver.","Écris une envie qui te fait sourire."],
["La chaleur du partage embellit les fêtes.","Partage une recette ou une jolie idée."],
["Chaque petite joie mérite d'être célébrée.","Repère trois détails agréables dans ta journée."],
["La curiosité est une étincelle de magie.","Découvre une nouvelle tradition de Noël."],
["Un instant de douceur peut devenir un joli souvenir.","Crée une petite décoration festive."],
["La bienveillance est une guirlande qui relie les cœurs.","Adresse quelques mots gentils à une personne de ton choix."],
["La créativité fait danser les étoiles.","Dessine, écris ou invente quelque chose pour le plaisir."],
["Ton rythme a toute sa place dans la magie des fêtes.","Choisis une activité à savourer tranquillement."],
["Les moments chaleureux sont de précieux trésors.","Crée une ambiance cosy avec quelques lumières."],
["La joie grandit dans les petites attentions.","Fais une surprise toute simple à quelqu'un ou à toi-même."],
["Que cette journée soit enveloppée de douceur et de lumière.","Accorde-toi un instant pour apprécier ce qui te fait du bien."]
];
const root=document.getElementById('noel'),q=id=>root.querySelector('#'+id);
const fmt=new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'long',year:'numeric',timeZone:'Europe/Paris'});
const paris=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Europe/Paris'}).formatToParts(new Date());
const part=t=>Number(paris.find(p=>p.type===t).value);
const today=Date.UTC(part('year'),part('month')-1,part('day'),12);
const campaignStart=Date.UTC(2026,11,9,12), campaignEnd=Date.UTC(2027,0,1,12);
const inSeason=today>=campaignStart&&today<campaignEnd;
const daily=t=>((Math.floor(t/86400000)%24)+24)%24;
let current=null,previous=-1,choices=[],saved=[];
try{saved=JSON.parse(localStorage.getItem('lcdc-noel-saved')||'[]');saved=Array.isArray(saved)?[...new Set(saved.filter(i=>Number.isInteger(i)&&i>=0&&i<words.length))]:[];}catch(e){saved=[];}
function shuffle(){
choices=[...words.keys()].filter(i=>i!==previous);
for(let i=choices.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[choices[i],choices[j]]=[choices[j],choices[i]];}
}
shuffle();
function draw(i){
if(!inSeason)return;
current=choices[i];previous=current;
q('quote').textContent='« '+words[current][0]+' »';
q('advice').textContent=words[current][1];
q('cards').hidden=true;q('cards').style.display='none';
q('invitation').hidden=true;q('hint').hidden=true;q('result').hidden=false;
q('notice').textContent='';q('manual').replaceChildren();q('save').textContent=saved.includes(current)?'♥ Gardée':'♡ Garder';q('quote').focus();
}
root.querySelectorAll('.christmas-card').forEach((b,i)=>b.onclick=()=>draw(i));
q('again').onclick=()=>{shuffle();q('result').hidden=true;q('cards').hidden=false;q('cards').style.display='flex';q('invitation').hidden=false;q('hint').hidden=false;root.querySelector('.christmas-card').focus();};
q('copy').onclick=async()=>{const t=words[current].join('\n\n')+'\n\nLes Courriers du Cœur';try{await navigator.clipboard.writeText(t);q('notice').textContent='Ta petite douceur est copiée !';}catch(e){const a=document.createElement('textarea');a.value=t;a.readOnly=true;a.setAttribute('aria-label','Parole et conseil à copier');q('manual').replaceChildren(a);q('notice').textContent='Appuie dans le texte et choisis Copier.';a.focus();a.select();}};
function showSaved(){
q('kept').hidden=!saved.length;q('savedlist').replaceChildren();
saved.forEach(i=>{if(!words[i])return;const d=document.createElement('details'),s=document.createElement('summary'),p=document.createElement('p');s.textContent=words[i][0];p.textContent=words[i][1];d.append(s,p);q('savedlist').append(d);});
}
q('save').onclick=()=>{if(!saved.includes(current))saved.push(current);try{localStorage.setItem('lcdc-noel-saved',JSON.stringify(saved));q('notice').textContent='Une petite douceur gardée sur cet appareil.';}catch(e){q('notice').textContent='Gardée pour cette session.';}q('save').textContent='♥ Gardée';showSaved();};
if(!inSeason){q('cards').hidden=true;q('hint').hidden=true;q('invitation').hidden=true;q('unavailable').hidden=false;}
for(let n=1;inSeason&&n<=7;n++){
const t=today-n*86400000;if(t<campaignStart)break;q('public-archive').hidden=false;
const w=words[daily(t)],d=document.createElement('details'),s=document.createElement('summary'),p=document.createElement('p'),a=document.createElement('p');
s.textContent='✧ '+fmt.format(new Date(t));p.textContent='« '+w[0]+' »';a.textContent=w[1];d.append(s,p,a);q('archives').append(d);
}
showSaved();
})();

