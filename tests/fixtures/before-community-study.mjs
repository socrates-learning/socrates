// Match only the exact reviewed Study integration sites. Retain all unrelated edits.
const edits = [
  [
    "'use client';\n\nimport {CommunityStudy, offerCommunity, type CommunityTurn} from './CommunityStudy';\nimport { communityEnabled } from './CommunityPilot';\n\nimport { toggleOccurrenceKey, topicDescendantIds } from '@/lib/topic-placement-graph';\n",
    "'use client';\n\nimport CommunityPilot, { communityEnabled } from './CommunityPilot';\n\nimport { toggleOccurrenceKey, topicDescendantIds } from '@/lib/topic-placement-graph';\n"
  ],
  [
    "  );\n  const [studyCandidate, setStudyCandidate] = useState<StudyCandidate | null>(null);\n  const [turn,setTurn]=useState<CommunityTurn|null>(null);\n  const mobileCommunity=useMobileStudy(mode==='study' && Boolean(turn?.copy));\n  const mobileStudy = useMobileStudy(mode === 'study' && Boolean(studyCandidate?.answer));\n  const [isStudySequenceComplete, setIsStudySequenceComplete] = useState(false);\n",
    "  );\n  const [studyCandidate, setStudyCandidate] = useState<StudyCandidate | null>(null);\n  const mobileStudy = useMobileStudy(mode === 'study' && Boolean(studyCandidate?.answer));\n  const [isStudySequenceComplete, setIsStudySequenceComplete] = useState(false);\n"
  ],
  [
    "  const studyCardFeedbackConfirmationTimer = useRef<number | null>(null);\n  const studyResponseRecordedForCard = useRef(false);\n  const [includeCommunity,setIncludeCommunity]=useState(false);\n  const [communityOnly,setCommunityOnly]=useState(false);\n  const communityActive=communityEnabled && role==='learner' && includeCommunity && !isSetupCramMode;\n  const mixedSession=useRef<string|null>(null);\n  const studyModeOpenLock = useRef(false);\n  const studySessionIdRef = useRef<string | null>(null);\n",
    "  const studyCardFeedbackConfirmationTimer = useRef<number | null>(null);\n  const studyResponseRecordedForCard = useRef(false);\n  const studyModeOpenLock = useRef(false);\n  const studySessionIdRef = useRef<string | null>(null);\n"
  ],
  [
    "\n    try {\n      // A Goal already owns its scoped session. Do not widen it.\n      const ordinaryStart=!studySessionIdRef.current;\n      if(ordinaryStart && communityActive && communityOnly){\n        setTurn(await offerCommunity(deck.id,null));\n        return;\n      }\n      const startup = await ensureStudySessionWithCandidate();\n      mixedSession.current=ordinaryStart && communityActive ? startup?.sessionId ?? null : null;\n\n      if (startup) {\n",
    "\n    try {\n      const startup = await ensureStudySessionWithCandidate();\n\n      if (startup) {\n"
  ],
  [
    "\n  async function leaveStudyMode(nextMode: Exclude<PlannerMode, 'study'>) {\n    setTurn(null);\n    mixedSession.current=null;\n    const pendingSession =\n      studySessionIdRef.current ||\n",
    "\n  async function leaveStudyMode(nextMode: Exclude<PlannerMode, 'study'>) {\n    const pendingSession =\n      studySessionIdRef.current ||\n"
  ],
  [
    "      studyResponseRecordedForCard.current = true;\n      void refreshLearnerProgress();\n      // Do not prefetch or consume the next ordinary candidate until feedback finishes.\n      if(mixedSession.current===sessionId){\n        const offered=await offerCommunity(deck.id,sessionId);\n        if(studySessionIdRef.current!==sessionId)return;\n        if(offered.copy){setTurn(offered);return}\n      }\n      await loadNextStudyCard(sessionId);\n    } catch (error) {\n",
    "      studyResponseRecordedForCard.current = true;\n      void refreshLearnerProgress();\n      await loadNextStudyCard(sessionId);\n    } catch (error) {\n"
  ],
  [
    "\n  if (mode === 'study') {\n    if(turn) return <>\n      {!mobileCommunity && <LearnerHeader classPrefix=\"study-v2\" brandHref=\"/\" onHomeClick={event=>{event.preventDefault();void leaveStudyMode('dashboard')}} items={items} />}\n      <CommunityStudy phone={mobileCommunity} key={turn.copy?.token || 'empty'} turn={turn}\n        exit={()=>void leaveStudyMode('dashboard')}\n        advance={async()=>{\n          if(turn.session){\n            if(studySessionIdRef.current!==turn.session)return;\n            await loadNextStudyCard(turn.session);\n            setTurn(current=>current===turn ? null : current);\n          }else{\n            const next=await offerCommunity(turn.deck,null);\n            setTurn(current=>current===turn ? next : current);\n          }\n        }}/>\n      <StudyModeStyles />\n    </>;\n    const studyAnswer = studyCandidate?.answer || null;\n    const authoredStudyExplanation =\n",
    "\n  if (mode === 'study') {\n    const studyAnswer = studyCandidate?.answer || null;\n    const authoredStudyExplanation =\n"
  ],
  [
    "                  </label>\n\n                  {communityEnabled && role==='learner' && <div>\n                    <label className=\"home-v2-study-option\">\n                      <input type=\"checkbox\" disabled={isSaving || isSetupCramMode} checked={communityActive}\n                        onChange={e=>{setIncludeCommunity(e.target.checked);setCommunityOnly(false)}}/>\n                      <span>Include Community Content</span>\n                    </label>\n                    {communityActive && <label className=\"home-v2-study-option\" style={{marginLeft:24}}>\n                      <input type=\"checkbox\" checked={communityOnly} disabled={isSaving}\n                        onChange={e=>setCommunityOnly(e.target.checked)}/>\n                      <span>Community Content Only</span>\n                    </label>}\n                  </div>}\n                </div>\n              </div>\n",
    "                  </label>\n\n                  {communityEnabled ? <CommunityPilot trial /> : <label className=\"home-v2-study-option home-v2-study-option-soon\">\n                    <input disabled type=\"checkbox\" />\n                    <span>\n                      Community / Trial Content <small>Coming soon</small>\n                    </span>\n                  </label>}\n                </div>\n              </div>\n"
  ]
];
export function beforeCommunityStudy(path,source){
  if(path!=='components/StudyPlanner.tsx'||edits.some(([s])=>source.split(s).length!==2))return source;
  for(const [s,prior] of edits)source=source.replace(s,()=>prior);
  return source;
}
