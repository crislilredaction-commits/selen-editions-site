"use client";

import { useEffect, useRef, useState } from "react";

const questions = [
{time:"8 h 55",title:"Le grand mystère du niveau des participants",story:"Deux participants maîtrisent déjà les bases. Trois découvrent complètement le sujet. Les autres se situent quelque part entre les deux.",choices:["Suivre mon programme sans rien changer.","Proposer une activité diagnostique et adapter les exercices.","Demander aux plus expérimentés de faire la formation à ma place."],correct:1,feedback:["Votre programme risque de perdre une partie du groupe dès le départ.","Excellent réflexe. Un diagnostic rapide permet de différencier les activités sans abandonner les objectifs.","L'entraide est utile, mais la responsabilité pédagogique reste la vôtre."]},
{time:"9 h 30",title:"Le projecteur a choisi la liberté",story:"Votre vidéoprojecteur refuse catégoriquement de fonctionner. Votre magnifique présentation de 62 diapositives est inaccessible.",choices:["Passer une heure à réparer le matériel.","Annuler la formation.","Utiliser mon plan de secours : tableau, supports et exercices pratiques."],correct:2,feedback:["Fixez une limite au dépannage pour préserver le temps pédagogique.","Une panne ne rend pas nécessairement la formation impossible.","Bien joué. Le support est un moyen, pas l'objectif de la formation."]},
{time:"10 h 45",title:"Le participant qui sait déjà tout",story:"Un participant intervient constamment pour raconter son expérience. Les autres commencent à décrocher.",choices:["Valoriser son expérience puis redistribuer la parole.","Lui demander de se taire jusqu'à midi.","Le laisser parler : cela me fera moins de travail."],correct:0,feedback:["Vous préservez la dynamique du groupe sans humilier le participant.","Vous risquez de créer une tension inutile.","Les autres participants ont aussi besoin de pratiquer et de s'exprimer."]},
{time:"13 h 30",title:"La digestion collective",story:"Après la pause déjeuner, huit personnes regardent votre présentation avec l'énergie d'un ordinateur en veille.",choices:["Augmenter le volume de ma voix.","Lancer une courte mise en situation en binômes.","Distribuer quarante pages de théorie."],correct:1,feedback:["Le volume sonore ne remplace pas l'engagement pédagogique.","Bonne décision. Une activité concrète peut relancer l'attention et mobiliser les acquis.","Vous risquez d'accentuer le décrochage."]},
{time:"15 h 15",title:"Le téléphone de l'entreprise",story:"Un salarié doit quitter la formation une heure plus tôt pour une urgence professionnelle.",choices:["Considérer qu'il a suivi toute la journée.","Ignorer son départ.","Tracer son temps réel de présence et organiser, si nécessaire, la suite avec les parties concernées."],correct:2,feedback:["La traçabilité doit refléter la réalité.","Son départ peut affecter les acquis et le suivi de la prestation.","Vous préservez la fiabilité du dossier et prenez en compte les objectifs restant à travailler."]},
{time:"16 h 30",title:"Le verdict final",story:"Tout le monde affirme avoir compris. Mais un exercice révèle que plusieurs participants ne maîtrisent pas encore une compétence essentielle.",choices:["Identifier les difficultés et proposer une remédiation ciblée.","Valider les acquis de tout le monde pour finir à l'heure.","Remplacer l'évaluation par un questionnaire de satisfaction."],correct:0,feedback:["Excellent. Vous distinguez les acquis réels des impressions et adaptez la suite.","Une validation doit correspondre aux acquis effectivement constatés.","La satisfaction et l'évaluation des acquis ne mesurent pas la même chose."]}
];

export default function FormateurSurvivalGame() {
  const [answers, setAnswers] = useState<number[]>([]);
  const [stage, setStage] = useState(0);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  useEffect(() => { if (moved.current) titleRef.current?.focus(); }, [stage]);
  const score = answers.filter((answer, i) => answer === questions[i].correct).length;
  const done = stage === questions.length;
  const q = questions[stage];
  const answered = answers.length > stage;
  const profile = score === 6 ? "Maître de l’imprévu" : score >= 4 ? "Formateur tout-terrain" : score >= 2 ? "Aventurier en apprentissage" : "Le café ne suffira pas";
  const result = score === 6 ? "Votre salle de formation pourrait être frappée par une invasion de photocopieuses rebelles : vous trouveriez encore une solution pédagogique." : score >= 4 ? "Vous possédez de solides réflexes. Quelques ajustements et vous serez redoutable." : score >= 2 ? "Vous avez de bonnes bases. Travaillez vos solutions de secours et votre capacité d’adaptation." : "Rassurez-vous, mieux vaut rencontrer ces difficultés dans un jeu que devant huit salariés un lundi matin.";
  const actionClass = "w-full rounded-md border border-[#8a6243] bg-[#5b3e2b] px-4 py-3 text-white font-semibold hover:bg-[#3e2a1f] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3e2a1f]";
  return (
    <div className="mt-6 border border-[#b28a62]/60 bg-[#f8efdf] p-4 sm:p-6 rounded-md shadow-sm" aria-label="Mission : formateur 2027">
      <p className="font-['Cinzel'] text-xs uppercase tracking-widest text-[#6b513d]">La Gazette Selen · Jeu pédagogique</p>
      <h3 className="mt-2 font-['Playfair_Display'] text-2xl font-bold text-[#3e2a1f]">Mission : formateur 2027</h3>
      <p className="mt-1 text-sm text-[#5a4031]">Le jeu de survie pédagogique</p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm text-[#3e2a1f]">
        <span>{answers.length} / {questions.length} épreuves terminées</span>
        <span aria-live="polite" className="font-semibold">Score : {score}/{questions.length}</span>
      </div>
      <progress aria-label="Progression du jeu" max={questions.length} value={answers.length} className="mt-2 w-full h-3 accent-[#98744b]" />
      {!done ? (
        <div className="mt-5">
          <div className="flex flex-wrap justify-between gap-2 text-sm text-[#6b513d]"><span>Épreuve {stage + 1} sur {questions.length}</span><span>{q.time}</span></div>
          <h4 ref={titleRef} tabIndex={-1} className="mt-2 font-['Playfair_Display'] text-xl font-bold text-[#3e2a1f]">{q.title}</h4>
          <p className="mt-3 leading-7 text-[#5a4031]">{q.story}</p>
          <div className="mt-4 space-y-3">
            {q.choices.map((choice, i) => {
              const correct = answered && i === q.correct;
              const wrong = answered && i === answers[stage] && !correct;
              return <button type="button" key={i} disabled={answered} onClick={() => setAnswers(a => a.length === stage ? [...a, i] : a)} className={"w-full rounded-md border px-4 py-3 text-left leading-6 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3e2a1f] " + (correct ? "border-[#42694d] bg-[#e6eedf] text-[#23412c]" : wrong ? "border-[#9c4c36] bg-[#f6e1d6] text-[#762d1b]" : "border-[#b28a62] bg-white/70 text-[#3e2a1f] enabled:hover:bg-[#efe1c9]")}>
                <span className="font-bold">{["A", "B", "C"][i]}. </span>{choice}
                {correct ? <span className="block font-semibold text-sm">✓ Bonne réponse</span> : wrong ? <span className="block font-semibold text-sm">✗ Votre réponse</span> : null}
              </button>;
            })}
          </div>
          {answered && <div className="mt-4 rounded-md border border-[#b28a62]/50 bg-white/50 p-4" role="status">
            <p className="font-semibold text-[#3e2a1f]">{answers[stage] === q.correct ? "Excellent réflexe !" : "Un imprévu de plus à maîtriser !"}</p>
            <p className="mt-2 text-[#5a4031]">{q.feedback[answers[stage]]}</p>
            <button type="button" className={actionClass + " mt-4"} onClick={() => { moved.current = true; setStage(s => s + 1); }}>{stage === questions.length - 1 ? "Découvrir mon résultat" : "Épreuve suivante"} →</button>
          </div>}
        </div>
      ) : (
        <div className="mt-5">
          <div className="rounded-md border border-[#b28a62] bg-white/50 p-4 text-center">
            <p className="font-['Cinzel'] text-3xl font-bold text-[#6b513d]">{score}/{questions.length}</p>
            <h4 ref={titleRef} tabIndex={-1} className="mt-2 font-['Playfair_Display'] text-2xl font-bold text-[#3e2a1f]">{profile}</h4>
            <p className="mt-3 leading-7 text-[#5a4031]">{result}</p>
          </div>
          <h5 className="mt-5 font-semibold text-[#3e2a1f]">Votre débriefing</h5>
          <ol className="mt-3 space-y-3">
            {questions.map((item, i) => <li key={item.title} className="border-b border-[#b28a62]/30 pb-3 text-[#5a4031]">
              <p className="font-semibold">{answers[i] === item.correct ? "✓ Bonne réponse" : "✗ À retravailler"} · {item.title}</p>
              <p className="mt-1 text-sm">{item.feedback[item.correct]}</p>
            </li>)}
          </ol>
          <button type="button" className={actionClass + " mt-4"} onClick={() => { moved.current = true; setAnswers([]); setStage(0); }}>Rejouer ↻</button>
        </div>
      )}
      <p className="mt-5 text-xs leading-5 text-[#6b513d]">Ce jeu est une mise en situation pédagogique fictive, et non une évaluation officielle de vos compétences professionnelles ou de votre conformité réglementaire. Aucune réponse n’est transmise ni enregistrée.</p>
    </div>
  );
}
