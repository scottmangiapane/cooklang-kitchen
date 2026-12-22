const app = document.getElementById('app');
let recipeCache = [];
let showingSamples = false;
let currentRecipe = null;
let baseServings = 2;
let selectedServings = 2;
let declaredServings = false;
let originalServingLabel = '';
let checkedIngredients = new Set();
let directoryOk = true;
const homeState = {query:'', scrollY:0};
// Each route change and servings request takes a new number; a response for an older one is dropped.
let navigation = 0;
let scaleRequest = 0;
let appliedServings = 2;
const SITE_TITLE = 'Cooklang Kitchen';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const prettyKey = k => String(k).replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/[_-]+/g,' ').replace(/\s+/g,' ').trim().replace(/\b\w/g, c=>c.toUpperCase());
const human = v => {
  if (Array.isArray(v)) return v.map(human).filter(Boolean).join(', ');
  if (v && typeof v === 'object') {
    if ('name' in v || 'url' in v) return [v.name, v.url].filter(Boolean).join(' — ');
    // Nested front matter, e.g. time: { prep, cook }: label each part.
    return Object.entries(v).map(([key, value]) => [prettyKey(key), human(value)]).filter(([, value]) => value).map(([key, value]) => `${key}: ${value}`).join(' · ');
  }
  return String(v ?? '');
};
const icon = (name, cls='') => window.kitchenIcon(name, cls);
const loadingMarkup = label => `<div class="loading" role="status"><span class="spinner"></span> ${label}</div>`;
const failureMarkup = message => `<div class="error-banner">${esc(message)}</div><button class="retry-button" type="button" data-action="retry">Try again</button>`;
const encodePath = id => id.split('/').map(encodeURIComponent).join('/');
function recipeUrl(id){ return '#/recipe/' + encodeURIComponent(id); }
function recipeApiUrl(id){ return '/api/recipes/' + encodePath(id); }
function photoUrl(id, size='detail', version=''){
  const query = new URLSearchParams({size});
  if(version) query.set('v', version);
  return '/api/photos/' + encodePath(id) + '?' + query.toString();
}
async function readApiJson(response, fallbackMessage){
  let data=null;
  try{data=await response.json();}catch{/* A non-JSON error response is handled below. */}
  if(!response.ok)throw new Error(response.status===404?fallbackMessage:(data?.error||fallbackMessage));
  if(!data||typeof data!=='object')throw new Error('The server returned an invalid response.');
  return data;
}
function tagMarkup(tags, limit=Infinity){ const all=tags||[]; const shown=all.slice(0,limit); const hidden=Math.max(0,all.length-shown.length); return shown.map(t=>`<span class="tag">${esc(t)}</span>`).join('')+(hidden?`<span class="tag tag-overflow" title="${hidden} more tags" aria-label="${hidden} more tags">+${hidden}</span>`:''); }
const TONES=4;
function toneFor(text){let h=0;for(const c of String(text))h=(h*31+c.codePointAt(0))>>>0;return h%TONES;}
function monogram(title){const ch=[...String(title).trim()].find(c=>/\p{L}|\p{N}/u.test(c));return ch?ch.toLocaleUpperCase():'•';}

async function loadIndex(nav, focus){
  document.title=SITE_TITLE;
  const cached=recipeCache.length>0;
  if(cached){renderHome();window.scrollTo(0,homeState.scrollY);if(focus)focusHeading();}
  else app.innerHTML=loadingMarkup('Loading recipes…');
  try{
    const data=await readApiJson(await fetch('/api/recipes',{cache:'no-store'}),'The library could not be read.');
    if(nav!==navigation) return;
    const recipes=data.recipes||[], samples=data.samples===true, dirOk=data.directory_ok!==false;
    const bannersChanged=samples!==showingSamples||dirOk!==directoryOk;
    const recipesChanged=JSON.stringify(recipes)!==JSON.stringify(recipeCache);
    recipeCache=recipes; showingSamples=samples; directoryOk=dirOk;
    if(!cached||bannersChanged)renderHome();
    else if(recipesChanged)updateHome();
    if(!cached&&focus)focusHeading();
  }catch(e){
    if(nav!==navigation||cached) return;
    app.innerHTML=failureMarkup(`Couldn't load the recipe library. ${e.message}`);
  }
}

function renderHome(){
  app.innerHTML=`
    ${!directoryOk?'<div class="error-banner">The configured recipes folder is not available inside the container. Verify the bind mount in compose.yaml.</div>':''}
    ${showingSamples?'<div class="sample-banner"><strong>These are sample recipes.</strong> Add your own .cook or .txt files to the Recipes folder and they\'ll replace the samples.</div>':''}
    <section class="hero"><div><p class="eyebrow">${showingSamples?'Sample library':'Your recipe library'}</p><h1 tabindex="-1">Recipes</h1></div><div class="hero-count"><span class="count-number" id="recipe-total"></span><span class="count-label" id="recipe-total-label"></span></div></section>
    <div class="search-wrap">${icon('search','search-icon')}<input class="search" id="recipe-search" type="search" placeholder="Search recipes or tags…" value="${esc(homeState.query)}" autocomplete="off" aria-label="Search recipes" aria-keyshortcuts="/"><span class="shortcut" title="Press / to focus search" aria-hidden="true">/</span></div>
    <div class="toolbar"><span class="results-label" id="results-count" role="status"></span></div>
    <div id="recipe-results"></div>
  `;
  updateHome();
}

function updateHome(){
  document.getElementById('recipe-total').textContent=recipeCache.length;
  document.getElementById('recipe-total-label').textContent=recipeCache.length===1?'recipe':'recipes';
  renderResults();
}

function renderResults(){
  const q=homeState.query.trim().toLocaleLowerCase();
  const recipes=recipeCache.filter(r=>!q || r.title.toLocaleLowerCase().includes(q) || (r.tags||[]).some(t=>t.toLocaleLowerCase().includes(q)) || r.id.toLocaleLowerCase().includes(q));
  recipes.sort((a,b)=>a.title.localeCompare(b.title,undefined,{sensitivity:'base'}));
  document.getElementById('results-count').textContent=`${recipes.length} ${recipes.length===1?'recipe':'recipes'}${q?' found':''}`;
  document.getElementById('recipe-results').innerHTML=recipes.length?`<div class="recipe-grid">${recipes.map(r=>{
    const photo = r.photo_available ? `<img class="card-photo" src="${esc(photoUrl(r.url_id,'card',r.photo_version))}" alt="" loading="lazy" decoding="async">` : '';
    return `<a class="recipe-card" href="${recipeUrl(r.url_id)}"><div class="card-media tone-${toneFor(r.title)}"><span class="card-monogram" aria-hidden="true">${esc(monogram(r.title))}</span>${photo}</div><h2 class="card-title">${esc(r.title)}</h2><div class="tag-row">${tagMarkup(r.tags,4)}</div><div class="card-footer"><span>${icon('forkKnife')} ${r.ingredient_count||0} ingredients</span><span>${icon('list')} ${r.step_count||0} steps</span></div></a>`;
  }).join('')}</div>`:`<div class="empty"><strong>${recipeCache.length?'No matching recipes':'No recipes found'}</strong><span>${recipeCache.length?'Try another name or tag.':'Add .cook or .txt recipe files to the mounted Recipes folder.'}</span></div>`;
}

function focusHeading(){
  app.querySelector('h1')?.focus({preventScroll:true});
}

// Keys shown elsewhere on the page. Keys match the parser's spelling exactly.
const HIDDEN_METADATA_KEYS = new Set(['title','description','tags','servings']);

// Metadata normalization is owned by the server; the browser only renders it.
function recipeMetadata(recipe){
  return recipe.display_metadata && typeof recipe.display_metadata === 'object'
    ? recipe.display_metadata
    : {};
}
function recipeTags(meta){
  const tags = Array.isArray(meta.tags) ? meta.tags : meta.tags == null ? [] : [meta.tags];
  return tags.map(tag=>String(tag).trim()).filter(Boolean);
}
function metadataCards(meta,photoAvailable=false){
  const items=Object.entries(meta)
    .filter(([key])=>!HIDDEN_METADATA_KEYS.has(key)&&!(photoAvailable&&key==='image'))
    .map(([key,value])=>({key:prettyKey(key),value:human(value)}))
    .filter(item=>item.value.trim());
  if(!items.length)return '';
  return `<div class="metadata-table">${items.map(({key,value})=>`<div class="metadata-item"><span class="metadata-key">${esc(key)}</span><div class="metadata-value">${esc(value)}</div></div>`).join('')}</div>`;
}
function sidebarIngredients(recipe){
  const ast=recipe.recipe,display=recipe.display;
  const groupedByIndex=new Map(display.groupedIngredients.map(item=>[item.index,item]));
  // Grouped quantities include all references, so show each ingredient once at its first use.
  const assigned=new Set();
  return ast.sections.map(section=>{
    const items=[];
    for(const content of section.content){
      const references=content.value?.items;
      if(!Array.isArray(references))continue;
      for(const reference of references){
        const index=reference.index;
        if(reference.type!=='ingredient'||assigned.has(index)||!display.ingredientListed[index])continue;
        const grouped=groupedByIndex.get(index);
        if(!grouped)continue;
        assigned.add(index);
        items.push({
          index,
          name:display.ingredientNames[index],
          optional:display.ingredientOptional[index],
          preparation:ast.ingredients[index].note||'',
          quantity:grouped.quantity,
        });
      }
    }
    return {name:section.name||'',items};
  }).filter(section=>section.items.length);
}
function sidebarCookware(recipe){
  const display=recipe.display;
  return display.groupedCookware.map(({index,quantity})=>({
    index,
    name:display.cookwareNames[index],
    optional:display.cookwareOptional[index],
    quantity,
  }));
}
function ingredientListMarkup(items,groupIndex){
  return `<ul class="ingredient-list">${items.map(item=>{
    const amount=item.quantity??'',id=`ing-${groupIndex}-${item.index}`;
    return `<li><input class="ingredient-check" type="checkbox" id="${id}" data-ingredient-index="${item.index}" ${checkedIngredients.has(item.index)?'checked':''}><label class="ingredient-label" for="${id}"><span class="ingredient-main">${amount!==''?`<span class="ingredient-amount">${esc(amount)}</span>`:''}<span class="ingredient-name">${esc(item.name)}</span>${item.optional?'<span class="optional">optional</span>':''}</span>${item.preparation?`<span class="ingredient-prep">${esc(item.preparation)}</span>`:''}</label></li>`;
  }).join('')}</ul>`;
}
function ingredientSectionsMarkup(sections){
  if(!sections.length)return '<p class="empty-list">No ingredients found in the markup.</p>';
  return sections.map((section,index)=>`<div class="ingredient-group">${section.name?`<h3 class="ingredient-section-heading">${esc(section.name)}</h3>`:''}${ingredientListMarkup(section.items,index)}</div>`).join('');
}
function cookwareMarkup(items){
  if(!items.length)return '<p class="empty-list">No cookware marked in this recipe.</p>';
  return `<ul class="cookware-list">${items.map(item=>{
    const amount=item.quantity??'';
    return `<li>${icon('cookingPot')}<span>${amount!==''?`<span class="cookware-amount">${esc(amount)}</span> `:''}${esc(item.name)}${item.optional?' <span class="optional">optional</span>':''}</span></li>`;
  }).join('')}</ul>`;
}
function ingredientTagMarkup(recipe,content){
  const ast=recipe.recipe,display=recipe.display;
  const mentions=content.value.items.filter(item=>item.type==='ingredient'&&display.ingredientListed[item.index])
    .map(reference=>({reference,ingredient:ast.ingredients[reference.index]}));
  if(!mentions.length)return '';
  return `<div class="step-ingredients" role="group" aria-label="Ingredients used in this step">${mentions.map(({reference,ingredient})=>{
    const amount=display.ingredientQuantities[reference.index]??'';
    return `<span class="step-ingredient-tag">${amount?`<b>${esc(amount)}</b> `:''}${esc(display.ingredientNames[reference.index])}${ingredient.note?` <span class="step-tag-prep">· ${esc(ingredient.note)}</span>`:''}${display.ingredientOptional[reference.index]?' <em>optional</em>':''}</span>`;
  }).join('')}</div>`;
}
function inlineItemMarkup(recipe,item){
  const ast=recipe.recipe,display=recipe.display;
  if(item.type==='text')return esc(item.value).replace(/\n/g,'<br>');
  if(item.type==='ingredient'){
    const ingredient=ast.ingredients[item.index];
    const name=display.ingredientNames[item.index],optional=display.ingredientOptional[item.index];
    return `<span class="inline-ingredient" title="Ingredient${optional?' (optional)':''}">${esc(name)}${optional?' · optional':''}</span>${ingredient.note?` <span class="inline-preparation">(${esc(ingredient.note)})</span>`:''}`;
  }
  if(item.type==='cookware'){
    const optional=display.cookwareOptional[item.index];
    return `<span class="inline-cookware" title="Cookware">${esc(display.cookwareNames[item.index])}</span>${optional?' <span class="optional">optional</span>':''}`;
  }
  if(item.type==='timer'){
    const timer=ast.timers[item.index];
    return `<span class="inline-timer">${icon('clock')} ${esc([timer.name,display.timerQuantities[item.index]].filter(Boolean).join(' '))}</span>`;
  }
  if(item.type==='inlineQuantity')return `<span class="inline-quantity">${esc(display.inlineQuantities[item.index])}</span>`;
  return '';
}
function contentTextMarkup(recipe,content){
  if(content.type==='text')return esc(content.value).replace(/\n/g,'<br>');
  return content.value.items.map(item=>inlineItemMarkup(recipe,item)).join('');
}
function textBlockText(value){
  if(typeof value==='string')return value;
  if(Array.isArray(value))return value.map(part=>part.value??part.text??'').join('');
  return human(value);
}
function noteMarkup(notes){
  return `<aside class="notes-box"><h3>Cook's notes</h3>${notes.map(text=>`<p>${esc(text).replace(/\n/g,'<br>')}</p>`).join('')}</aside>`;
}

function servingLabel(){
  return declaredServings&&selectedServings===baseServings?originalServingLabel:`${selectedServings} ${selectedServings===1?'serving':'servings'}`;
}
function renderServingControl(){
  const helper=declaredServings?`Original servings: ${esc(originalServingLabel)}`:'Original servings not specified';
  // aria-disabled rather than disabled, so a button keeps focus when it reaches a limit.
  return `<div class="serving-control"><div class="serving-copy"><span class="serving-label">Servings</span><span class="serving-current" id="serving-current"></span><span class="serving-helper">${helper}</span></div><div class="serving-stepper"><button type="button" data-action="servings-down" aria-label="Decrease servings">${icon('minus')}</button><output id="serving-count" aria-live="polite"></output><button type="button" data-action="servings-up" aria-label="Increase servings">${icon('plus')}</button></div></div>`;
}
function updateServingControl(){
  const current=document.getElementById('serving-current'),label=servingLabel();
  current.textContent=label;
  current.title=label;
  document.getElementById('serving-count').textContent=selectedServings;
  app.querySelector('[data-action="servings-down"]').setAttribute('aria-disabled',String(selectedServings<=1));
  app.querySelector('[data-action="servings-up"]').setAttribute('aria-disabled',String(selectedServings>=100));
}
function servingStateFor(meta){
  const label=human(meta.servings).trim();
  const servings=typeof meta.servings==='number'?meta.servings:Number.parseFloat(label);
  if(label&&Number.isFinite(servings)&&servings>0){
    originalServingLabel=label;
    declaredServings=true;
    baseServings=Math.max(1,Math.round(servings));
  }else{
    declaredServings=false;
    originalServingLabel='';
    baseServings=2;
  }
  selectedServings=baseServings;
  appliedServings=baseServings;
}

async function loadRecipe(id,nav,focus){
  document.title=SITE_TITLE;
  app.innerHTML=loadingMarkup('Loading recipe…');
  window.scrollTo(0,0);
  try{
    const data=await readApiJson(await fetch(recipeApiUrl(id),{cache:'no-store'}),'Recipe not found.');
    if(nav!==navigation)return;
    renderRecipe(data);
    if(focus)focusHeading();
  }catch(e){
    if(nav!==navigation)return;
    app.innerHTML=failureMarkup(`Couldn't open this recipe. ${e.message}`);
  }
}
function methodMarkup(recipe){
  let stepCount=0,currentSection='',markup='',notes=[];
  const flushNotes=()=>{if(notes.length)markup+=noteMarkup(notes);notes=[];};
  for(const section of recipe.recipe.sections){
    const sectionName=section.name||'';
    const notesOnly=sectionName.trim().toLocaleLowerCase()==='notes'
      &&section.content.length>0
      &&section.content.every(content=>content.type==='textBlock');
    if(sectionName&&sectionName!==currentSection&&!notesOnly)markup+=`<h3 class="section-label">${esc(sectionName)}</h3>`;
    currentSection=sectionName;
    for(const content of section.content){
      if(content.type==='textBlock'){notes.push(textBlockText(content.value));continue;}
      flushNotes();
      if(content.type!=='step'&&content.type!=='text')continue;
      const text=contentTextMarkup(recipe,content);
      if(!text.trim())continue;
      stepCount++;
      markup+=`<article class="step"><div class="step-number">${String(stepCount).padStart(2,'0')}</div><div class="step-body"><p>${text}</p>${content.type==='step'?ingredientTagMarkup(recipe,content):''}</div></article>`;
    }
    flushNotes();
  }
  return {markup:markup||'<p class="empty-list">No instruction steps were detected. The original file is available below.</p>',stepCount};
}
function renderRecipe(recipe){
  currentRecipe=recipe;
  if(recipe.parser_error){app.innerHTML=`<div class="error-banner">This recipe could not be parsed: ${esc(recipe.parser_error)}</div><details class="raw-toggle" open><summary>View original Cooklang source</summary><pre>${esc(recipe.source||'')}</pre></details>`;return;}
  const meta=recipeMetadata(recipe);
  servingStateFor(meta);
  checkedIngredients=new Set();
  const ingredientSections=sidebarIngredients(recipe),ingredientCount=ingredientSections.reduce((count,section)=>count+section.items.length,0),cookware=sidebarCookware(recipe);
  const title=String(meta.title||recipe.id.replace(/\.cook(?:\.txt)?$|\.txt$/i,'').replace(/[_-]/g,' ')||'Untitled recipe');
  document.title=`${title} · ${SITE_TITLE}`;
  const tags=recipeTags(meta),photo=recipe.photo_available?`<img class="recipe-photo" src="${esc(photoUrl(recipe.url_id,'detail',recipe.photo_version))}" alt="">`:'';
  const method=methodMarkup(recipe);
  const description=typeof meta.description==='string'?meta.description.trim():'';
  const descriptionMarkup=description?`<p class="recipe-description">${esc(description)}</p>`:'';
  const tagsMarkup=tags.length?`<div class="recipe-tags">${tagMarkup(tags)}</div>`:'';
  app.innerHTML=`
    <section class="recipe-header ${recipe.photo_available?'has-photo':''}"><div class="recipe-header-copy"><h1 class="recipe-title" tabindex="-1">${esc(title)}</h1>${descriptionMarkup}${tagsMarkup}<div class="recipe-deck"><span class="meta-pill">${icon('forkKnife')} <b>${ingredientCount}</b> ingredients</span><span class="meta-pill">${icon('list')} <b>${method.stepCount}</b> steps</span></div>${metadataCards(meta,recipe.photo_available)}</div>${photo?`<div class="recipe-photo-frame">${photo}</div>`:''}</section>
    <div class="detail-layout"><aside class="ingredients-column"><section class="side-section"><div class="serving-row">${renderServingControl()}</div><div class="error-banner" id="scale-error" role="alert" hidden></div><h2 class="section-heading">Ingredients <span>(${ingredientCount})</span></h2><div id="ingredient-sections">${ingredientSectionsMarkup(ingredientSections)}</div></section><section class="side-section"><h2 class="section-heading">${icon('cookingPot')} Cookware</h2><div id="cookware-list">${cookwareMarkup(cookware)}</div></section></aside><section class="instructions"><h2 class="section-heading instruction-heading">${icon('list')} Method</h2><div id="method-steps">${method.markup}</div></section></div>
    <details class="raw-toggle"><summary>View original Cooklang source</summary><pre id="raw-source"></pre></details>`;
  document.getElementById('raw-source').textContent=recipe.source;
  updateServingControl();
}
// Only the quantities change, so the rest of the page (focus, open panels) is left alone.
function applyScaledRecipe(recipe){
  currentRecipe=recipe;
  document.getElementById('ingredient-sections').innerHTML=ingredientSectionsMarkup(sidebarIngredients(recipe));
  document.getElementById('cookware-list').innerHTML=cookwareMarkup(sidebarCookware(recipe));
  document.getElementById('method-steps').innerHTML=methodMarkup(recipe).markup;
}
async function changeServings(delta){
  const target=selectedServings+delta;
  if(target<1||target>100||!currentRecipe)return;
  selectedServings=target;
  updateServingControl();
  const request=++scaleRequest,nav=navigation;
  const error=document.getElementById('scale-error');
  try{
    const response=await fetch(recipeApiUrl(currentRecipe.url_id)+'?scale='+encodeURIComponent(target/baseServings),{cache:'no-store'});
    const data=await readApiJson(response,'Could not load the recipe.');
    if(request!==scaleRequest||nav!==navigation)return;
    applyScaledRecipe(data);
    appliedServings=target;
    error.hidden=true;
  }catch(e){
    if(request!==scaleRequest||nav!==navigation)return;
    selectedServings=appliedServings;
    updateServingControl();
    error.textContent=`Couldn't scale this recipe. ${e.message}`;
    error.hidden=false;
  }
}

function route(){
  if(document.getElementById('recipe-search'))homeState.scrollY=window.scrollY;
  const focus=navigation>0;
  const nav=++navigation;
  const hash=location.hash||'#/';
  if(hash==='#/'||hash==='#'||hash==='#/home'){loadIndex(nav,focus);return;}
  const match=hash.match(/^#\/recipe\/(.+)$/);
  if(match){let id;try{id=decodeURIComponent(match[1]);}catch{id=match[1];}loadRecipe(id,nav,focus);return;}
  location.hash='/';
}

// Typing redraws only the results: replacing the search box would detach the
// mobile keyboard, which stops held-down backspace, autocorrect and dictation.
app.addEventListener('input',e=>{
  if(e.target.id!=='recipe-search')return;
  homeState.query=e.target.value;
  renderResults();
});
app.addEventListener('change',e=>{
  if(!e.target.classList.contains('ingredient-check'))return;
  const index=Number(e.target.dataset.ingredientIndex);
  if(e.target.checked)checkedIngredients.add(index);else checkedIngredients.delete(index);
});
app.addEventListener('click',e=>{
  const action=e.target.closest('[data-action]')?.dataset.action;
  if(action==='retry')route();
  else if(action==='servings-down')changeServings(-1);
  else if(action==='servings-up')changeServings(1);
});
// Image errors don't bubble, hence the capture phase.
app.addEventListener('error',e=>{
  const img=e.target;
  if(!(img instanceof HTMLImageElement))return;
  if(img.classList.contains('recipe-photo'))img.parentElement?.classList.add('photo-missing');
  img.remove();
},true);

history.scrollRestoration='manual';
window.addEventListener('hashchange',route);
window.addEventListener('keydown',e=>{
  if(e.isComposing)return;
  const active=document.activeElement;
  if(e.key==='/'&&!['INPUT','TEXTAREA','SELECT'].includes(active?.tagName)&&!active?.isContentEditable&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
    const search=document.getElementById('recipe-search');
    if(search){e.preventDefault();search.focus();}
  }
  if(e.key==='Escape'&&active?.id==='recipe-search'&&active.value){
    active.value='';
    homeState.query='';
    renderResults();
  }
});
route();
