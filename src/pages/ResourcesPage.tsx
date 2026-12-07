import { useRef, useState } from 'react'
import './ResourcesPage.css'
import { measureResourceEvent } from '../lib/audienceMeasurement'
const resourceIds = ['tool_1', 'tool_2', 'tool_3'] as const

const exercises = [
 { title: 'Mon cerveau tourne en boucle', intro: 'Cinq minutes pour prendre du recul sur une pensée qui revient.', prompts: ['Quelle pensée revient sans cesse ?', 'Quels faits puis-je vérifier, indépendamment de mes interprétations ?', 'Quelle petite action est possible maintenant ? Si aucune ne l’est, quand pourrai-je y revenir ?'], end: 'Vous pouvez choisir de revenir à cette question plus tard. Il n’est pas nécessaire de tout résoudre maintenant.' },
 { title: 'Ma météo intérieure', intro: 'Reconnaître ce que vous ressentez, sans vous juger.', prompts: ['Quelle émotion est présente ? Joie, tristesse, colère, peur, calme, ou autre ?', 'De quoi ai-je besoin aujourd’hui ?', 'Quel petit geste pourrait répondre à ce besoin ?'], end: 'Votre émotion peut évoluer. Vous pouvez aussi revenir à cet exercice un autre jour.' },
 { title: 'Je fais le tri', intro: 'Faire la différence entre agir, influencer et accepter une limite.', prompts: ['Sur quoi puis-je agir directement ?', 'Sur quoi puis-je avoir une influence, sans garantir le résultat ?', 'Qu’est-ce qui ne dépend pas de moi ?'], end: 'Choisissez une action réaliste dans la première réponse. Le reste peut attendre.' }
]
export function ResourcesPage() {
 const [selected, setSelected] = useState<number | null>(null)
 const [answers, setAnswers] = useState<string[]>(['','',''])
 const [finished, setFinished] = useState(false)
 const completionRecorded = useRef(false)
 const reset = () => {completionRecorded.current=false;setSelected(null); setAnswers(['','','']); setFinished(false)}
 const exercise = selected === null ? null : exercises[selected]
 return <main className="resources-page">
 <p className="cdc-eyebrow">DES OUTILS POUR LE QUOTIDIEN</p>
 <h1>Les Ressources du Cœur</h1>
 <p>Comprendre ce que l’on ressent, retrouver des repères et avancer à son rythme.</p>
 <p className="resources-note">Gratuit, sans inscription. Vos réponses restent dans cette page et ne sont ni enregistrées ni envoyées par ces exercices.</p>
 {!exercise ? <div className="resources-grid">{exercises.map((item,i)=><article key={item.title}><h2>{item.title}</h2><p>{item.intro}</p><button onClick={()=>{completionRecorded.current=false;setSelected(i);setFinished(false);measureResourceEvent('resource_start',resourceIds[i])}}>Commencer</button></article>)}</div> :
 <section className="resources-exercise"><button className="resources-back" onClick={reset}>Retour aux exercices (efface mes réponses)</button><h2>{exercise.title}</h2><p>{exercise.intro}</p>
 {exercise.prompts.map((prompt,i)=><label key={prompt}>{prompt}<textarea rows={4} value={answers[i]} onChange={e=>{const value=e.target.value;setAnswers(old=>old.map((a,j)=>i===j?value:a));setFinished(false)}} /></label>)}
 <button onClick={()=>{if(!completionRecorded.current && selected !== null){completionRecorded.current=true;measureResourceEvent('resource_complete',resourceIds[selected])}setFinished(true)}}>Terminer mon exercice</button>
 {finished && <div role="status"><p>{exercise.end}</p><button onClick={reset}>Effacer mes réponses et revenir</button></div>}</section>}
 <p className="resources-note">Ces outils d’introspection ne remplacent pas un accompagnement médical ou psychologique. Vous pouvez arrêter à tout moment.</p>
 <nav aria-label="Pour aller plus loin"><a href="/eclairages" onClick={()=>measureResourceEvent('resource_link','eclairages')}>Lire les Éclairages du Cœur</a> · <a href="/#tous-les-courriers" onClick={()=>measureResourceEvent('resource_link','courriers')}>Découvrir les Courriers</a></nav>
 </main>
}
