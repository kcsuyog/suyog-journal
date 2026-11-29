type BuildRole = 'type' | 'image' | 'layout' | 'detail';
type BuildPhase = 'queued' | 'building' | 'complete';
type TextLine = { top: number; bottom: number; left: number; right: number };
type BuildTarget = {
  element: HTMLElement;
  role: BuildRole;
  phase: BuildPhase;
  inView: boolean;
};
type BuildJob = { target: BuildTarget; startedAt: number; duration: number; lines: TextLine[] };
type AgentActivity =
  | { kind: 'parked' }
  | { kind: 'building'; job: BuildJob }
  | { kind: 'pointing'; target: BuildTarget; startedAt: number; corner: number }
  | { kind: 'following' };
type Pointer = { x: number; y: number; movedAt: number };
type Hover = { kind: 'outside' } | { kind: 'content'; x: number; y: number } | { kind: 'interactive'; x: number; y: number; element: Element };
type AgentPresentation = { kind: 'normal' } | { kind: 'scattering'; fromX: number; fromY: number; x: number; y: number; startedAt: number };
type Agent = {
  name: string;
  color: string;
  cursor: HTMLDivElement;
  selection: HTMLDivElement;
  label: HTMLSpanElement;
  dimensions: HTMLSpanElement;
  outline: SVGRectElement;
  x: number;
  y: number;
  activity: AgentActivity;
  presentation: AgentPresentation;
  vx: number;
  vy: number;
};
const roles: Record<BuildRole, string> = {
  type: 'typing', image: 'placing image', layout: 'drawing layout', detail: 'finishing touches',
};
const interactiveSelector = 'a[href], button, input, select, textarea, summary, [role="button"], [role="link"], [onclick], [contenteditable]:not([contenteditable="false"])';

function interactiveElement(element: Element): Element | null {
  const control = element.closest(interactiveSelector);
  if (control) return control;
  const label = element.closest('label');
  if (label?.control) return label;
  return getComputedStyle(element).cursor === 'pointer' ? element : null;
}

function isInteractive(element: Element): boolean { return interactiveElement(element) !== null; }

export function initAgentSwarm() {
  const root = document.querySelector<HTMLElement>('[data-agent-swarm]');
  if (!root) return;
  const rootData = root.dataset;
  const stage = root.querySelector<HTMLElement>('.agent-swarm__stage')!;
  const replay = document.querySelector<HTMLButtonElement>('[data-agent-replay]')!;
  const show = document.querySelector<HTMLButtonElement>('[data-agent-show]')!;
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  const compact = matchMedia('(max-width: 600px)');
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
  const pageData = document.documentElement.dataset;
  const arrivedFromSite = pageData.agentEntry === 'internal';
  const initialFallback = pageData.agentBoot === 'fallback';
  document.querySelectorAll<HTMLElement>('.article .prose > *').forEach(element => {
    element.dataset.agentBuild = element.querySelector('img') ? 'image' : element.matches('pre, table, ul, ol, blockquote, hr') ? 'layout' : 'type';
  });
  const targets: BuildTarget[] = [...document.querySelectorAll<HTMLElement>('[data-agent-build]')].filter(element => !element.parentElement?.closest('[data-agent-build]')).map(element => ({
    element, role: (element.dataset.agentBuild || 'layout') as BuildRole, phase: 'complete', inView: false,
  }));
  const lookup = new Map(targets.map(target => [target.element, target]));
  let mode: 'building' | 'shown' = 'shown';
  let frame = 0;
  let previousTime = 0;
  let pointer: Pointer | null = null;
  let hover: Hover = { kind: 'outside' };
  let pointTimer: number | undefined;
  let pointRequested = true;
  let pointRound = 0;
  let viewportDirty = true;
  let scatterElement: Element | null = null;
  let scatterGeometry = '';
  const motionAllowed = () => !preference.matches && document.documentElement.dataset.motion !== 'off';
  rootData.agentHover = hover.kind;
  const cursorGraphic = '<svg viewBox="0 0 20 25" fill="none"><path d="M2 2L3 20L8 15L12 23L15 21L11 14L18 13L2 2Z" fill="currentColor" stroke="white" stroke-width="1.5" stroke-linejoin="round"/></svg>';
  const agents: Agent[] = [
    { name: 'Layout', color: '#7761be' },
    { name: 'Writer', color: '#c15c8e' },
    { name: 'Stylist', color: '#348878' },
    { name: 'Curator', color: '#a77626' },
    { name: 'Scout', color: '#667ac0' },
  ].map((definition, index) => {
    const cursor = document.createElement('div');
    cursor.className = 'agent-cursor';
    cursor.dataset.agentName = definition.name;
    cursor.dataset.agentActivity = 'parked';
    cursor.dataset.agentPresentation = 'normal';
    cursor.style.setProperty('--agent-color', definition.color);
    cursor.innerHTML = cursorGraphic;
    const label = document.createElement('span');
    label.className = 'agent-cursor__label';
    cursor.append(label);
    const selection = document.createElement('div');
    selection.className = 'agent-selection';
    selection.style.setProperty('--agent-color', definition.color);
    const drawing = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    drawing.setAttribute('width', '100%');
    drawing.setAttribute('height', '100%');
    const outline = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    outline.setAttribute('width', '100%');
    outline.setAttribute('height', '100%');
    outline.setAttribute('pathLength', '1');
    drawing.append(outline);
    selection.append(drawing);
    for (let i = 0; i < 4; i++) selection.append(document.createElement('i'));
    const dimensions = document.createElement('span');
    dimensions.className = 'agent-selection__dimensions';
    selection.append(dimensions);
    cursor.hidden = selection.hidden = true;
    stage.append(selection, cursor);
    return { ...definition, cursor, selection, label, dimensions, outline, x: innerWidth * (index + 1) / 6, y: innerHeight * .6, vx: 0, vy: 0, activity: { kind: 'parked' }, presentation: { kind: 'normal' } };
  });

  function setPhase(target: BuildTarget, phase: BuildPhase) {
    target.phase = phase;
    target.element.dataset.agentState = phase;
    if (phase !== 'building') target.element.style.removeProperty('clip-path');
  }

  function setActivity(agent: Agent, activity: AgentActivity) {
    agent.activity = activity;
    agent.cursor.dataset.agentActivity = activity.kind;
    agent.cursor.hidden = activity.kind === 'parked' && agent.presentation.kind === 'normal';
    agent.selection.hidden = activity.kind !== 'building' || agent.presentation.kind === 'scattering';
    if (activity.kind !== 'following') agent.cursor.removeAttribute('data-agent-follow');
    else agent.cursor.dataset.agentFollow = '';
    if (activity.kind !== 'pointing') agent.cursor.removeAttribute('data-agent-point-target');
    if (activity.kind !== 'building' || agent.presentation.kind === 'scattering') agent.cursor.style.opacity = '1';
  }

  function finish(agent: Agent) {
    if (agent.activity.kind === 'building') setPhase(agent.activity.job.target, 'complete');
    setActivity(agent, { kind: 'parked' });
  }

  function refreshViewport() {
    for (const target of targets) {
      const rect = target.element.getBoundingClientRect();
      target.inView = !target.element.closest('[hidden]') && rect.bottom > 0 && rect.top < innerHeight * .92;
    }
    viewportDirty = false;
  }

  function clearScatter() {
    scatterElement = null;
    scatterGeometry = '';
    for (const agent of agents) {
      agent.presentation = { kind: 'normal' };
      agent.cursor.dataset.agentPresentation = 'normal';
      agent.cursor.removeAttribute('data-agent-scatter-x');
      agent.cursor.removeAttribute('data-agent-scatter-y');
      agent.cursor.hidden = agent.activity.kind === 'parked';
      agent.selection.hidden = agent.activity.kind !== 'building';
      if (agent.activity.kind === 'building') agent.label.textContent = `${agent.name} · ${roles[agent.activity.job.target.role]}`;
    }
  }

  function scatter(element: Element, x: number, y: number) {
    if (!motionAllowed() || !finePointer.matches || compact.matches || document.hidden) { clearScatter(); return; }
    const rect = element.getBoundingClientRect();
    const geometry = `${rect.left},${rect.top},${rect.width},${rect.height},${innerWidth},${innerHeight}`;
    const tooClose = agents.some(agent => agent.presentation.kind === 'scattering' && Math.hypot(agent.presentation.x - x, agent.presentation.y - y) < 130);
    if (scatterElement === element && scatterGeometry === geometry && !tooClose) return;
    scatterElement = element;
    scatterGeometry = geometry;
    cancelPointTimer();
    const points = [0.08, .28, .5, .72, .92].flatMap(fx => [.14, .38, .64, .86].map(fy => ({ x: Math.max(40, Math.min(innerWidth - 40, innerWidth * fx)), y: Math.max(45, Math.min(innerHeight - 65, innerHeight * fy)) })));
    const away = points.filter(point => Math.hypot(point.x - x, point.y - y) >= 150 && (point.x < rect.left - 70 || point.x > rect.right + 70 || point.y < rect.top - 70 || point.y > rect.bottom + 70));
    const plain = away.filter(point => { const hit = document.elementFromPoint(point.x + 2, point.y + 2); return !hit || !isInteractive(hit); });
    const candidates = plain.length >= agents.length ? plain : away.length >= agents.length ? away : points.filter(point => Math.hypot(point.x - x, point.y - y) >= 150);
    const chosen: { x: number; y: number }[] = [];
    for (const agent of agents) {
      const remaining = candidates.filter(point => !chosen.includes(point));
      const destination = remaining.reduce((best, point) => {
        const score = (candidate: { x: number; y: number }) => Math.min(...chosen.map(other => Math.hypot(candidate.x - other.x, candidate.y - other.y)), Math.hypot(candidate.x - x, candidate.y - y)) + Math.hypot(candidate.x - x, candidate.y - y) * .15;
        return score(point) > score(best) ? point : best;
      }, remaining[0] ?? points[chosen.length % points.length]);
      chosen.push(destination);
      agent.presentation = { kind: 'scattering', fromX: agent.x, fromY: agent.y, ...destination, startedAt: performance.now() };
      agent.cursor.dataset.agentPresentation = 'scattering';
      agent.cursor.dataset.agentScatterX = String(destination.x);
      agent.cursor.dataset.agentScatterY = String(destination.y);
      agent.cursor.hidden = false;
      agent.selection.hidden = true;
      agent.cursor.style.opacity = '1';
      agent.vx = agent.vy = 0;
    }
    requestTick();
  }

  function animateScatter(now: number) {
    let moving = false;
    for (const agent of agents) {
      if (agent.presentation.kind !== 'scattering') continue;
      const plan = agent.presentation;
      const p = Math.max(0, Math.min(1, (now - plan.startedAt) / 900));
      const eased = 1 - (1 - p) ** 3;
      agent.x = plan.fromX + (plan.x - plan.fromX) * eased;
      agent.y = plan.fromY + (plan.y - plan.fromY) * eased;
      agent.cursor.hidden = false;
      agent.selection.hidden = true;
      agent.cursor.style.opacity = '1';
      agent.label.textContent = `${agent.name} · making room`;
      placeCursor(agent);
      moving ||= p < 1;
    }
    return moving;
  }

  function updateHover(x: number, y: number) {
    const hit = document.elementFromPoint(x, y);
    const element = hit ? interactiveElement(hit) : null;
    const kind = element ? 'interactive' : hit ? 'content' : 'outside';
    const changed = hover.kind !== kind;
    hover = element ? { kind: 'interactive', x, y, element } : hit ? { kind: 'content', x, y } : { kind: 'outside' };
    rootData.agentHover = kind;
    if (element) { pointer = null; scatter(element, x, y); }
    else if (scatterElement) clearScatter();
    if (changed) {
      pointRequested = true;
      requestTick();
    }
  }

  function refreshHover() {
    if (hover.kind !== 'outside') updateHover(hover.x, hover.y);
  }

  function hasWork() {
    return agents.some(agent => agent.activity.kind === 'building') || (mode === 'building' && targets.some(target => target.phase === 'queued' && target.inView && !target.element.closest('[hidden]')));
  }

  function cancelPointTimer() {
    if (pointTimer !== undefined) clearTimeout(pointTimer);
    pointTimer = undefined;
  }

  function stopAmbient() {
    pointer = null;
    pointRequested = true;
    cancelPointTimer();
    for (const agent of agents) if (agent.activity.kind !== 'building') setActivity(agent, { kind: 'parked' });
  }

  function placeCursor(agent: Agent) {
    const scattering = agent.presentation.kind === 'scattering';
    const pointedElement = !scattering && agent.activity.kind === 'pointing' ? document.elementFromPoint(agent.x + 2, agent.y + 2) : null;
    agent.cursor.hidden = !scattering && (agent.activity.kind === 'parked' || (pointedElement !== null && isInteractive(pointedElement)));
    agent.cursor.style.transform = `translate3d(${agent.x}px, ${agent.y}px, 0)`;
    agent.label.style.left = agent.x > innerWidth - 170 ? '-140px' : '16px';
    agent.label.style.top = agent.y > innerHeight - 60 ? '-22px' : '22px';
  }

  function animateAmbient(now: number, follow: number, step: number) {
    if (!finePointer.matches || compact.matches || hasWork()) {
      stopAmbient();
      return false;
    }
    if (hover.kind === 'interactive') return false;
    if (pointer && now - pointer.movedAt < 1200) {
      cancelPointTimer();
      pointRequested = true;
      agents.forEach((agent, index) => {
        setActivity(agent, { kind: 'following' });
        agent.label.textContent = `${agent.name} · exploring`;
        const angle = index * Math.PI * 2 / agents.length + now / 1800;
        const radius = 75 + index * 14;
        const x = Math.max(4, Math.min(innerWidth - 24, pointer!.x + Math.cos(angle) * radius));
        const y = Math.max(4, Math.min(innerHeight - 30, pointer!.y + Math.sin(angle) * radius));
        const damping = Math.pow(.73, step);
        agent.vx = (agent.vx + (x - agent.x) * .065 * step) * damping;
        agent.vy = (agent.vy + (y - agent.y) * .065 * step) * damping;
        agent.x = Math.max(4, Math.min(innerWidth - 24, agent.x + agent.vx * step));
        agent.y = Math.max(4, Math.min(innerHeight - 30, agent.y + agent.vy * step));
        placeCursor(agent);
      });
      return true;
    }
    pointer = null;
    if (pointRequested) {
      pointRequested = false;
      const visible = targets.filter(target => target.phase === 'complete' && target.inView && !target.element.closest('[hidden]') && !isInteractive(target.element));
      const content = visible.filter(target => target.element.closest('main'));
      const candidates = content.length >= 3 ? content : visible;
      if (!candidates.length) { stopAmbient(); return false; }
      agents.forEach((agent, index) => {
        const target = candidates[(pointRound + index) % candidates.length];
        setActivity(agent, { kind: 'pointing', target, startedAt: now, corner: index % 4 });
        agent.label.textContent = `${agent.name} · checking details`;
        agent.cursor.dataset.agentPointTarget = String(targets.indexOf(target));
        agent.vx = agent.vy = 0;
      });
      pointRound = (pointRound + 1) % candidates.length;
      cancelPointTimer();
      pointTimer = window.setTimeout(() => {
        pointTimer = undefined;
        pointRequested = true;
        viewportDirty = true;
        requestTick();
      }, 3800);
    }
    let moving = false;
    for (const agent of agents) {
      if (agent.activity.kind !== 'pointing') continue;
      const { target, startedAt, corner } = agent.activity;
      const rect = target.element.getBoundingClientRect();
      const x = Math.max(4, Math.min(innerWidth - 24, corner % 2 ? rect.right - 14 : rect.left + Math.min(32, rect.width * .15)));
      const y = Math.max(4, Math.min(innerHeight - 50, corner > 1 ? rect.bottom - 12 : rect.top + Math.min(22, rect.height * .5)));
      if (now - startedAt < 1350) {
        agent.x += (x - agent.x) * follow;
        agent.y += (y - agent.y) * follow;
        moving = true;
      } else { agent.x = x; agent.y = y; }
      placeCursor(agent);
    }
    return moving;
  }

  function updateControls() {
    replay.hidden = false;
    replay.disabled = !motionAllowed();
    show.hidden = mode === 'shown';
  }

  function revealAll() {
    if (!motionAllowed() || document.hidden) clearScatter();
    mode = 'shown';
    cancelAnimationFrame(frame);
    frame = 0;
    agents.forEach(finish);
    targets.forEach(target => setPhase(target, 'complete'));
    stopAmbient();
    viewportDirty = true;
    updateControls();
    requestTick();
  }

  function textLines(element: HTMLElement): TextLine[] {
    const box = element.getBoundingClientRect();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const lines: TextLine[] = [];
    while (walker.nextNode()) {
      if (!walker.currentNode.textContent?.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(walker.currentNode);
      for (const rect of range.getClientRects()) {
        if (!rect.width || !rect.height) continue;
        const line = lines.find(item => Math.abs(item.top - (rect.top - box.top)) < 5);
        if (line) {
          line.right = Math.max(line.right, rect.right - box.left);
          line.bottom = Math.max(line.bottom, rect.bottom - box.top);
        } else lines.push({ top: rect.top - box.top, bottom: rect.bottom - box.top, left: rect.left - box.left, right: rect.right - box.left });
      }
    }
    return lines.sort((a, b) => a.top - b.top);
  }

  function requestTick() {
    if (!frame && motionAllowed() && !document.hidden) frame = requestAnimationFrame(tick);
  }

  function assign(now: number) {
    const available = targets.filter(target => target.phase === 'queued' && target.inView && !target.element.closest('[hidden]'));
    available.sort((a, b) => a.element.getBoundingClientRect().top - b.element.getBoundingClientRect().top);
    const capacity = compact.matches ? 2 : 5;
    for (const agent of agents.slice(0, capacity)) {
      if (agent.activity.kind === 'building') continue;
      const target = available.shift();
      if (!target) break;
      setPhase(target, 'building');
      setActivity(agent, { kind: 'building', job: { target, startedAt: now, duration: target.element.closest('.site-header') ? 950 : target.role === 'type' ? 1850 : 1600, lines: target.role === 'type' ? textLines(target.element) : [] } });
      agent.label.textContent = `${agent.name} · ${roles[target.role]}`;
    }
    updateControls();
  }

  function tick(now: number) {
    frame = 0;
    if (!motionAllowed() || document.hidden) return;
    const delta = Math.min(now - previousTime || 16, 32);
    const follow = 1 - Math.exp(-delta / 65);
    previousTime = now;
    if (viewportDirty) {
      refreshViewport();
      refreshHover();
    }
    if (hasWork()) stopAmbient();
    if (mode === 'building') assign(now);
    for (const agent of agents) {
      if (agent.activity.kind !== 'building') continue;
      const job = agent.activity.job;
      const element = job.target.element;
      const rect = element.getBoundingClientRect();
      if (element.closest('[hidden]') || rect.bottom < -40 || rect.top > innerHeight + 80) {
        finish(agent);
        continue;
      }
      const elapsed = (now - job.startedAt) / job.duration;
      const p = Math.max(0, Math.min(1, (elapsed - .12) / .72));
      let x = rect.left + rect.width * p;
      let y = rect.top + rect.height * p;
      if (job.target.role === 'type' && job.lines.length) {
        const totalWidth = job.lines.reduce((sum, line) => sum + line.right - line.left, 0);
        let remaining = p * totalWidth;
        let line = job.lines[0];
        for (const candidate of job.lines) {
          line = candidate;
          if (remaining <= line.right - line.left) break;
          remaining -= line.right - line.left;
        }
        const width = Math.floor(Math.max(0, Math.min(line.right - line.left, remaining)) / 7) * 7;
        const edge = line.left + width;
        element.style.clipPath = p >= 1 ? 'none' : `polygon(0 0, 100% 0, 100% ${Math.max(0, line.top - 2)}px, ${edge}px ${Math.max(0, line.top - 2)}px, ${edge}px ${line.bottom + 3}px, 0 ${line.bottom + 3}px)`;
        x = rect.left + edge;
        y = rect.top + line.bottom - 6;
      } else {
        element.style.clipPath = `inset(0 ${job.target.role === 'image' ? (1 - p) * 100 : 0}% ${(1 - p) * 100}% 0)`;
        if (job.target.role !== 'image') {
          const perimeter = (rect.width + rect.height) * 2;
          const distance = p * perimeter;
          if (distance < rect.width) { x = rect.left + distance; y = rect.top; }
          else if (distance < rect.width + rect.height) { x = rect.right; y = rect.top + distance - rect.width; }
          else if (distance < 2 * rect.width + rect.height) { x = rect.right - (distance - rect.width - rect.height); y = rect.bottom; }
          else { x = rect.left; y = rect.bottom - (distance - 2 * rect.width - rect.height); }
        }
      }
      const fade = Math.min(1, elapsed / .1, (1 - elapsed) / .14);
      const selection = agent.selection;
      selection.style.transform = `translate3d(${rect.left - 5}px, ${rect.top - 5}px, 0)`;
      selection.style.width = `${rect.width + 10}px`;
      selection.style.height = `${rect.height + 10}px`;
      selection.style.opacity = String(Math.max(0, fade));
      agent.outline.style.strokeDashoffset = String(1 - Math.min(1, p * 1.7));
      agent.dimensions.textContent = `${Math.round(rect.width)} × ${Math.round(rect.height)}`;
      if (agent.presentation.kind === 'normal') {
        agent.x += (Math.max(0, Math.min(innerWidth - 24, x)) - agent.x) * follow;
        agent.y += (Math.max(0, Math.min(innerHeight - 28, y)) - agent.y) * follow;
        placeCursor(agent);
        agent.cursor.style.opacity = String(Math.max(0, fade));
      }
      if (elapsed >= 1) finish(agent);
    }
    const ambientMoving = animateAmbient(now, follow, delta / 16);
    const scatterMoving = animateScatter(now);
    updateControls();
    if (hasWork() || ambientMoving || scatterMoving) requestTick();
  }

  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const target = lookup.get(entry.target as HTMLElement);
      if (target) target.inView = entry.isIntersecting;
    }
    requestTick();
  }, { rootMargin: '20px 0px -8% 0px', threshold: 0 });
  targets.forEach(target => observer.observe(target.element));

  function start(rebuildMenu = true) {
    if (!motionAllowed()) { revealAll(); return; }
    cancelAnimationFrame(frame);
    frame = 0;
    agents.forEach(finish);
    stopAmbient();
    mode = 'building';
    for (const target of targets) {
      const rect = target.element.getBoundingClientRect();
      target.inView = rect.bottom > 0 && rect.top < innerHeight * .92;
      setPhase(target, rect.bottom <= 0 || target.element.contains(document.activeElement) || (!rebuildMenu && target.element.closest('.site-header')) ? 'complete' : 'queued');
    }
    updateControls();
    requestTick();
  }

  root.hidden = false;
  replay.addEventListener('click', () => {
    pageData.agentBoot = 'ready';
    scrollTo({ top: 0, behavior: 'instant' });
    refreshHover();
    start();
  });
  show.addEventListener('click', revealAll);
  function revealTarget(element: Element) {
    const target = lookup.get(element.closest<HTMLElement>('[data-agent-build]')!);
    if (!target) return;
    const agent = agents.find(item => item.activity.kind === 'building' && item.activity.job.target === target);
    if (agent) finish(agent);
    else setPhase(target, 'complete');
    updateControls();
  }
  document.addEventListener('focusin', event => {
    if (event.target instanceof Element) revealTarget(event.target);
  });
  const menuTargets = targets.filter(target => target.element.closest('.site-header'));
  addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse') return;
    for (const target of menuTargets) {
      if (target.phase === 'complete') continue;
      const rect = target.element.getBoundingClientRect();
      if (event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom) revealTarget(target.element);
    }
    updateHover(event.clientX, event.clientY);
    if (!motionAllowed() || !finePointer.matches || compact.matches || document.hidden || hover.kind === 'interactive') return;
    if (viewportDirty) refreshViewport();
    if (hasWork()) return;
    pointer = { x: event.clientX, y: event.clientY, movedAt: performance.now() };
    requestTick();
  }, { passive: true });
  addEventListener('pointerover', event => {
    if (event.pointerType === 'mouse') updateHover(event.clientX, event.clientY);
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => {
    hover = { kind: 'outside' };
    rootData.agentHover = hover.kind;
    clearScatter();
    pointer = null;
    pointRequested = true;
    requestTick();
  });
  finePointer.addEventListener('change', () => { if (!finePointer.matches) { clearScatter(); stopAmbient(); } });
  compact.addEventListener('change', () => {
    if (compact.matches) { clearScatter(); stopAmbient(); agents.slice(2).forEach(finish); }
  });
  const motionObserver = new MutationObserver(() => {
    if (!motionAllowed()) revealAll();
    else { pointRequested = true; requestTick(); }
    updateControls();
  });
  motionObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
  preference.addEventListener('change', () => {
    if (!motionAllowed()) revealAll();
    else { pointRequested = true; requestTick(); }
    updateControls();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearScatter();
      cancelAnimationFrame(frame);
      frame = 0;
      agents.forEach(finish);
      stopAmbient();
    } else requestTick();
  });
  addEventListener('resize', () => {
    for (const agent of agents) if (agent.activity.kind === 'building' && agent.activity.job.target.role === 'type') agent.activity.job.lines = textLines(agent.activity.job.target.element);
    viewportDirty = true;
    pointRequested = true;
    requestTick();
  }, { passive: true });
  addEventListener('scroll', () => { viewportDirty = true; pointRequested = true; refreshHover(); requestTick(); }, { passive: true });
  addEventListener('pagehide', event => {
    clearScatter();
    revealAll();
    stopAmbient();
    cancelAnimationFrame(frame);
    frame = 0;
    if (!event.persisted) {
      observer.disconnect();
      motionObserver.disconnect();
    }
  });
  if (initialFallback) revealAll();
  else {
    start(!arrivedFromSite);
    pageData.agentBoot = 'ready';
  }
  rootData.agentInitialized = 'true';
}
