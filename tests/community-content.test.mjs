import assert from 'node:assert/strict';
import test from 'node:test';
import * as jsx from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import {compile, React, reader, model, mountPersonalField} from './fixtures/personal-card-authoring.mjs';
import {saveStandaloneCard} from '../lib/standalone-custom-cards.ts';
import * as batches from '../lib/community-batches.ts';

const text='[Community UAT 2026-12-31 #1] What organ pumps blood through the circulatory system?';
const sourceOf=value=>{
  const session=new model.PersonalCardSession('',4000);
  assert.equal(session.apply(session.state.tr.insertText(value)),true);
  return session.source;
};
const prompt=sourceOf(text);
const answer='**Heart** and *blood*';
const item={id:'submission',card:'card',library:'lib',libraryName:'Science',prompt,answer,citation:'',kind:'Card',state:'Submitted',revision:1};
const modules={react:React,'react/jsx-runtime':jsx,'./MarkdownContent':reader};
const card=compile('components/CommunityCardText.tsx',modules);
const css={__esModule:true,default:{scroll:'scroll',item:'item',copy:'copy'}};
const study=compile('components/CommunityStudy.tsx',{...modules,'./CommunityCardText':card,'./CommunityStudy.module.css':css,
  'lucide-react':{ThumbsUp:()=>null,ThumbsDown:()=>null},'@/lib/supabase':{}});
const render=(source,as)=>renderToStaticMarkup(React.createElement(card.CommunityCardText,{source,as}));

test('SOC-001 editor punctuation, literal slashes, paths, code, math and formatting survive Card presentation',()=>{
  assert.notEqual(prompt,text);
  for(const value of [text,String.raw`C:\notes\[unit-1]\#1`,String.raw`\alpha + \beta = \frac{1}{2}`,String.raw`foo_bar() /\\server\share/ [a-z] \* \- \#`]){
    const source=sourceOf(value);
    assert.equal(reader.cardMarkdownSummary(source),value);
    for(const tag of ['strong','p','h1','h2'])assert.equal(render(source,tag),'<'+tag+'>'+value+'</'+tag+'>');
  }
  assert.equal(render(answer,'p'),'<p><strong>Heart</strong> and <em>blood</em></p>');
  assert.match(render('- One\n- Two','strong'),/<ul><li>One<\/li><li>Two<\/li><\/ul>/);
  assert.doesNotMatch(render('[Link](https://example.org)','h1'),/<a /);
  assert.match(render('[Link](https://example.org)','p'),/<a href="https:\/\/example.org"/);
  assert.doesNotMatch(render('<script>bad</script> [x](javascript:bad)','p'),/<script|<a /);
});

async function mount(t,rpc) {
  const field=await mountPersonalField({value:''});
  const {dom,act,PersonalCardField}=field;
  const {document,HTMLElement,HTMLDialogElement}=dom.window;
  HTMLElement.prototype.scrollTo=()=>{};
  HTMLDialogElement.prototype.showModal=function(){this.open=true};
  const host=document.body.appendChild(document.createElement('div'));
  const root=(await import('react-dom/client')).createRoot(host);
  t.after(async()=>{await act(()=>root.unmount());await field.close()});
  const {default:Pilot}=compile('components/CommunityPilot.tsx',{...modules,'./CommunityCardText':card,
    './CommunityStudy':study,'@/lib/community-batches':batches,'./Packages':{ContributionProgress:()=>null},
    './creator/PersonalCardField':{PersonalCardField},'@/lib/supabase':{supabase:{rpc}},
    './CommunityPilot.module.css':css},{process:{env:{SOCRATES_PRIVATE_CATALOG:'1'}},setTimeout,clearTimeout});
  const show=(component,props)=>act(()=>root.render(React.createElement(component,props)));
  const click=target=>act(()=>{
    const el=typeof target==='string'?[...host.querySelectorAll('button')].find(b=>b.textContent===target):target;
    assert.ok(el,String(target));el.click();
  });
  return {field,host,click,act,show,Pilot};
}

test('SOC-001 real editor, save payload, Share, submitted copy, revision preview and Study use one Card contract',async t=>{
  let submitted;
  const {field,host,click,show,Pilot}=await mount(t,async(name,{op,data})=>{
    assert.equal(name,'community_pilot');
    if(op==='submit'){submitted=JSON.parse(JSON.stringify(data.batch[0]));return {data:1}}
    assert.equal(op,'view');
    return {data:{admin:false,items:submitted?[item]:[],cards:[{...item,id:'card',names:['Topic'],topics:['node']}]}};
  });
  await field.type(text);
  const client={from:()=>({insert:row=>({select:()=>({single:()=>({data:row})})})})};
  const saved=await saveStandaloneCard(client,'learner',{source:'official',topicId:'node',libraryId:'lib'},field.props.value,answer,null);
  assert.equal(saved.question,prompt);
  await show(Pilot,{});await click('Community');await click('Share');
  assert.equal(host.querySelector('.copy strong').textContent,text);
  await field.input(host.querySelector('input[type=search]'),'[Community UAT 2026-12-31 #1]');
  await click(host.querySelector('input[type=radio]'));await click('Review selection (1)');
  assert.equal(host.querySelector('.copy strong').textContent,text);
  assert.equal(host.querySelector('.copy em').textContent,'blood');
  await click(host.querySelector('input[required]'));await click('Submit for review');
  assert.equal(submitted.prompt,saved.question);assert.equal(submitted.answer,saved.answer);
  await field.input(host.querySelector('input[type=search]'),'2026-12-31');
  assert.equal(host.querySelector('.item strong').textContent,text);
  await click(host.querySelector('.item'));
  assert.equal(host.querySelector('.copy strong').textContent,text);
  assert.equal(host.querySelector('.ProseMirror').textContent,text);
  assert.ok(!host.querySelector('textarea[aria-label="Question source"]'));
  await click('Review copy');
  assert.equal(host.querySelector('form .copy strong').textContent,text);
  assert.equal(host.querySelector('form .copy em').textContent,'blood');
  await click('Edit copy');
  assert.equal(host.querySelector('.ProseMirror').textContent,text);
  await click(host.querySelector('[aria-label="Question editor mode"] button[title]'));
  assert.equal(host.querySelector('textarea[aria-label="Question source"]').value,prompt);
  for(const phone of [true,false]){
    await show(study.CommunityStudy,{key:String(phone),phone,turn:{copy:item}});
    assert.equal(host.querySelector('h1').textContent,text);
    await click(host.querySelector('[role=button]'));
    assert.equal(host.querySelector('h2').textContent,text);
    assert.equal(host.querySelector('p em').textContent,'blood');
  }
  await show(study.CommunityStudy,{turn:{copy:null}});
  assert.match(host.textContent,/No eligible Community Cards/);
  await show(study.CommunityStudy,{turn:{copy:null,unavailable:true}});
  assert.match(host.textContent,/Community unavailable/);
});

test('SOC-002 queue filters, stale results and Administrator integration preview',async t=>{
  const pending=[];
  const row={...item,library_name:'Science',total:0,state:'Accepted'};
  const {host,show,Pilot,click,field,act}=await mount(t,async(name,{op,data})=>{
    if(op==='view')return {data:{admin:true,items:[row]}};
    assert.equal(op,'queue');
    return new Promise(resolve=>pending.push({query:data,finish:rows=>resolve({data:{topics:['Science'],states:['Accepted'],count:rows.length,rows}})}));
  });
  const tick=()=>act(()=>new Promise(resolve=>setTimeout(resolve,205)));
  await show(Pilot,{admin:true});await click('Community review');await tick();
  await act(()=>pending[0].finish([]));
  const input=host.querySelector('input[type=search]');
  await field.input(input,'2026');await tick();
  await field.input(input,'2026-12-31');
  const topic=host.querySelector('select');
  await act(()=>{topic.value='Science';topic.dispatchEvent(new field.dom.window.Event('change',{bubbles:true}))});
  assert.match(host.textContent,/Updating submissions/);
  await tick();assert.equal(pending.length,3);
  assert.equal(pending[2].query.topic,'Science');assert.equal(pending[2].query.search,'2026-12-31');
  await act(()=>pending[2].finish([row]));
  await act(()=>pending[1].finish([]));
  assert.equal(host.querySelector('.item strong').textContent,text);
  await click(host.querySelector('.item'));await tick();
  assert.equal(host.querySelector('.copy strong').textContent,text);
  assert.match(host.textContent,/Integrate into official Library/);
  const action=host.querySelector('select');
  await act(()=>{action.value='Integrated';action.dispatchEvent(new field.dom.window.Event('change',{bubbles:true}))});
  assert.equal(host.querySelector('button[type=submit]').disabled,false);
  assert.equal(host.querySelector('.copy strong').textContent,text);
  assert.equal(reader.questionMarkdownSummary(prompt,'visual_markdown_v1'),text);
  assert.equal(reader.questionMarkdownSummary(answer,'visual_markdown_v1'),'Heart and blood');
});

test('SOC-001 Sourceror titles and citations stay literal, incompatible Card conversion is guarded',async t=>{
  const title=String.raw`Evidence \Archive\#2 **reference**`;
  const source={...item,id:'source',kind:'Add source',prompt:title,citation:title,state:'Accepted'};
  const cardRow={...item,state:'Accepted',prompt:'protein_beta_chain'};
  const rows=[source,cardRow];
  const {host,show,Pilot,click,field,act}=await mount(t,async(name,{op,data})=>{
    if(op==='view')return {data:{admin:true,items:rows.filter(r=>r.id===data.id)}};
    assert.equal(op,'queue');
    return {data:{count:rows.length,rows}};
  });
  const tick=()=>act(()=>new Promise(resolve=>setTimeout(resolve,205)));
  await show(Pilot,{admin:true});await click('Community review');await tick();
  assert.equal(host.querySelector('.item strong').textContent,title);
  await click(host.querySelector('.item'));await tick();
  assert.equal(host.querySelector('.copy strong').textContent,title);
  assert.equal(host.querySelector('.copy small').textContent,'Reference · '+title);
  await click('← All submissions');await tick();
  await click(host.querySelectorAll('.item')[1]);await tick();
  const action=host.querySelector('select');
  await act(()=>{action.value='Integrated';action.dispatchEvent(new field.dom.window.Event('change',{bubbles:true}))});
  assert.equal(host.querySelector('button[type=submit]').disabled,true);
  assert.match(host.textContent,/would display different text/);
});
