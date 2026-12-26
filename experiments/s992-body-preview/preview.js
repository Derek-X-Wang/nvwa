'use strict';
(() => {
  const {body, NAMES, PLANES, limbGap, connectorOnset, thighMargin, inspect} = PinnedModel;
  const MAX = 15, RATIO = 1.1989428584605075, GAP = .018;
  const ZERO = Object.freeze({chest:0, waist:0, hip:0});
  const empty = {faces:[], seams:[], neck:[], hem:[], cuffs:[]};
  const $ = id => document.getElementById(id);
  const inputs = Object.fromEntries(NAMES.map(name => [name, $(name)]));
  let current, neutral, baseline, metrics, draws = 0;
  const scenes = [];
  const invalidRatio = p => (1+p.waist/100)/(1+p.chest/100) > RATIO ||
    (1+.30*(p.waist/30))/(1+.30*(p.chest/30)) > RATIO;

  // Every entry to rendering uses this one strict percentage guard.
  function guard(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Reflect.ownKeys(value).length !== NAMES.length ||
        !NAMES.every(name => Object.hasOwn(value,name))) {
      return {ok:false, reason:'Provide chest, waist and hip as a numeric percentage triplet.'};
    }
    const pct = {};
    for (const name of NAMES) {
      const descriptor = Object.getOwnPropertyDescriptor(value,name);
      const item = descriptor?.value;
      if (typeof item !== 'number' || !Number.isFinite(item) || Math.abs(item) > MAX) {
        return {ok:false, reason:'Each percentage must be a finite number from −15 to +15.'};
      }
      pct[name] = item === 0 ? 0 : item;
    }
    if (invalidRatio(pct)) {
      return {ok:false, reason:'Waist is too large relative to chest for the tested envelope.'};
    }
    return {ok:true, pct};
  }

  function model(pct) {
    return body.state(Object.fromEntries(NAMES.map(name => [name,pct[name]/30])));
  }
  function sample(state, pct) {
    const measured = body.measureBody(state.bodySpec);
    const deltas = Object.fromEntries(NAMES.map(name => [name,
      100*(measured[name].circumference/baseline[name].circumference-1)]));
    const upper = Math.min(...[64,128].map(grid => inspect(state.parts,.18,GAP,grid).gap));
    const lower = limbGap(state.parts,['forearm','hand'],
      sign => ['torso','upper chest','pelvis',`${sign} thigh`,`${sign} shin`]).gap;
    const thigh = Math.min(...Array.from({length:9},(_,i) => thighMargin(state.parts,PLANES.hip+.04*(i-4)/4)));
    return {pct, measured, deltas, upper, lower, thigh, opening:state.opening,
      connector:connectorOnset(state.parts), ratio:(1+pct.waist/100)/(1+pct.chest/100)};
  }
  function paint(which) {
    for (const scene of scenes) {
      if (which && scene.which !== which) continue;
      scene.paint(scene.which === 'neutral' ? neutral.parts : current.parts, [], empty);
      draws++;
    }
  }
  function updateDetails() {
    const fixed = n => n.toFixed(4);
    const items = [
      ...NAMES.map(name => [name[0].toUpperCase()+name.slice(1)+' circumference change',
        `${metrics.deltas[name].toFixed(3)}% · ${fixed(metrics.measured[name].circumference)} units`]),
      ['Both arms open by',metrics.opening.toFixed(3)+'°'],
      ['Waist / chest factor',metrics.ratio.toFixed(9)],
      ['Sampled upper-arm gap',fixed(metrics.upper)+' units'],
      ['Sampled forearm / hand gap',fixed(metrics.lower)+' units'],
      ['Sampled thigh margin',fixed(metrics.thigh)+' units'],
      ['Earliest sampled connector overlap (Z = 0)',metrics.connector === null ? 'None sampled' : 'Y = '+fixed(metrics.connector)]
    ];
    $('metrics').replaceChildren(...items.flatMap(([label,value]) => {
      const dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = label; dd.textContent = value;
      return [dt,dd];
    }));
  }
  function showValues(pct) {
    for (const name of NAMES) {
      inputs[name].value = String(pct[name]);
      $(name+'-value').textContent = (pct[name] > 0 ? '+' : '')+String(pct[name])+'%';
    }
  }

  function apply(value) {
    const result = guard(value);
    if (!result.ok) return result;
    const next = model(result.pct), nextMetrics = sample(next,result.pct);
    current = next; metrics = nextMetrics;
    paint('current');
    showValues(result.pct);
    updateDetails();
    $('notice').textContent = '';
    return result;
  }

  // UI-only snapping. Move the active control on a tenth-percent lattice.
  // Retry in the safe direction after rounding, including floating boundaries.
  function drag(name, requested) {
    if (!NAMES.includes(name) || typeof requested !== 'number' || !Number.isFinite(requested)) {
      return {ok:false, reason:'Invalid slider input.'};
    }
    const previous = metrics.pct;
    const limited = Math.min(MAX,Math.max(-MAX,requested));
    let tick = Math.round(limited*10);
    let candidate = {...previous,[name]:tick/10};
    const raw = {...previous,[name]:limited};
    const stopped = invalidRatio(raw) || invalidRatio(candidate);
    if (stopped) {
      if (name === 'waist') {
        tick = Math.min(tick,Math.floor(1000*(RATIO*(1+previous.chest/100)-1)));
      } else if (name === 'chest') {
        tick = Math.max(tick,Math.ceil(1000*((1+previous.waist/100)/RATIO-1)));
      }
      candidate = {...previous,[name]:tick/10};
      while (!guard(candidate).ok && tick >= -MAX*10 && tick <= MAX*10) {
        tick += name === 'waist' ? -1 : 1;
        candidate = {...previous,[name]:tick/10};
      }
    }
    const result = apply(candidate);
    if (result.ok) {
      if (stopped) $('notice').textContent = `${name === 'chest' ? 'Chest' : 'Waist'} stopped at the envelope limit. The other controls stay at their current values.`;
      else if (requested !== limited) $('notice').textContent = 'Stopped at the ±15% limit.';
    }
    return result;
  }

  function reset() {
    return apply(ZERO);
  }

  try {
    neutral = model(ZERO);
    baseline = body.measureBody(neutral.bodySpec);
    current = neutral;
    metrics = sample(neutral,ZERO);
    for (const which of ['neutral','current']) for (const [view,angle] of [['front',0],['angle',Math.PI/4]]) {
      scenes.push({which, paint:SleeveRenderer($(`${which}-${view}`),false,null,true,true,angle)});
    }
    paint();
    showValues(ZERO); updateDetails();
    $('identity').textContent = `Body gate ${PreviewIdentity.gate} / ${PreviewIdentity.run} · Preview ${PreviewIdentity.head}`;
    for (const name of NAMES) inputs[name].addEventListener('input',() => {
      const result = drag(name,inputs[name].valueAsNumber);
      if (!result.ok) {
        showValues(metrics.pct);
        $('notice').textContent = result.reason;
      }
    });
    $('reset').addEventListener('click',reset);
    window.addEventListener('resize',() => paint());
    // Direct input and read-only evidence use the same path as real controls.
    window.preview = Object.freeze({apply,drag,reset,snapshot:() => structuredClone({pct:metrics.pct,
      state:current,metrics,draws,identity:PreviewIdentity})});
    requestAnimationFrame(() => requestAnimationFrame(() => {
      $('timing').textContent = `Ready in ${Math.round(performance.now())} ms · offline`;
      $('timing').dataset.readyMs = String(performance.now());
      for (const input of Object.values(inputs)) input.disabled = false;
      $('reset').disabled = false;
    }));
  } catch (error) {
    $('timing').textContent = 'Preview unavailable: '+error.message;
    throw error;
  }
})();
