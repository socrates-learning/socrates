import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewSuggestion, reviewThresholds } from '../lib/concept-quality.ts';

const sample = { eligible: 30, coverage: 90, repetition: 70, outcomes: { median: 12, rate: 60 } };
test('Quality guidance requires sufficient, unsuppressed multi-signal evidence', () => {
  for (const data of [null, {...sample, eligible:29}, {...sample, outcomes:null}])
    assert.equal(reviewSuggestion({available:3, sample:data}), 'More observations needed');
  for (const data of [{...sample, coverage:65}, {...sample, repetition:20},
    {...sample, outcomes:{median:25, rate:85}}, {...sample, outcomes:{median:5, rate:50}}])
    assert.equal(reviewSuggestion({available:3, sample:data}), 'No review signal');
});
test('Quality guidance distinguishes thin inventory from scope and supports conservative limits', () => {
  assert.match(reviewSuggestion({available:3, sample}), /^Consider more Questions/);
  assert.match(reviewSuggestion({available:9, sample}), /^Review Concept scope/);
  assert.equal(reviewSuggestion({available:3, sample}, {...reviewThresholds, minimumLearners:40}), 'More observations needed');
});

import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as quality from '../lib/concept-quality.ts';

test('large Concept reports paginate, filter, sort and disclose only permitted details', () => {
  const source = readFileSync(new URL('../app/admin/concept-quality/ConceptQuality.tsx', import.meta.url), 'utf8');
  const state = [], exports = {};
  let index;
  const jsx = (type, props) => typeof type === 'function' ? type(props) : {type,props};
  const modules = {
    'react/jsx-runtime': {jsx,jsxs:jsx,Fragment:'fragment'},
    react: {useMemo: fn=>fn(),useRef:()=>({current:null}),useState: initial=>{
      const i=index++;
      if (!(i in state)) state[i]=initial;
      return [state[i],next=>{state[i]=next;}];
    }},
    '@/lib/concept-quality':quality, '@/lib/supabase':{}, 'lucide-react':{},
    './quality.module.css':{}, '../users/AdminUsers.module.css':{},
  };
  vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,
    jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true,target:ts.ScriptTarget.ES2022}}).outputText,
    {exports,require:key=>modules[key]});
  const rows = Array.from({length:2000},(_,i)=>({
    id:'internal-'+i,name:'Concept '+String(i).padStart(4,'0'),available:i+1,
    placements:[{libraryId:'A',library:'Alpha',topicId:i%2?'x':'y',topic:i%2?'X':'Y'}],
    sample:i===1000?{...sample, outcomes:{...sample.outcomes,mean:7,achieved:15,working:15}}:
      i===1001?{...sample,outcomes:null}:null
  }));
  const walk=n=>Array.isArray(n)?n.flatMap(walk):n?.props?[n,...walk(n.props.children)]:typeof n==='string'?[n]:[];
  const render=()=>{index=0;return walk(exports.QualityTable({rows}));};
  const buttons=()=>render().filter(n=>n.type==='button');
  const click=name=>buttons().find(n=>walk(n).includes(name)).props.onClick();
  const names=()=>buttons().filter(n=>'aria-expanded' in n.props).map(n=>walk(n).at(-1));
  const change=(type,i,value)=>render().filter(n=>n.type===type)[i].props.onChange({target:{value}});
  assert.equal(names().length,25);
  click('Next');assert.equal(names()[0],'Concept 0025');
  click('Avg. attempts');assert.equal(names()[0],'Concept 1000');
  click('Avg. attempts');assert.equal(names()[0],'Concept 1000');
  click('Concept 1000');assert.ok(render().includes('Median attempts'));
  assert.ok(!render().some(n=>typeof n==='string' && n.includes('internal-')));
  click('Review status');assert.ok(render().includes('Insufficient data'));
  change('input',0,'CONCEPT 1001');assert.equal(names().length,1);
  assert.ok(render().includes('Withheld for privacy'));
  click('Concept 1001');assert.ok(!render().includes('Median attempts'));
  change('select',0,'A');change('select',1,'y');assert.equal(names().length,0);
  change('select',0,'');assert.equal(names().length,1);
});
