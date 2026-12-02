export const OBSERVATORY_CONTRACT_VERSION = '0.1.0';

const REQUIRED_FIELDS = Object.freeze([
  'id', 'title', 'family', 'scale', 'scaleAxis', 'status',
  'representations', 'sources', 'roadmap',
]);

function issue(level, code, message, field = null) {
  return Object.freeze({ level, code, message, field });
}

function createLookup(items) {
  return new Set((items || []).map((item) => item.id));
}

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

// LOT 20: the "measured performance" criterion is done only with real-device runs of the ?perf=1
// mode (lumi-himalaya-perf/1) recorded in the registry: >= 1 desktop run on a GTX 1650 and >= 1 run
// on a real phone in its mobile layout (mobile user agent: Android or iPhone + "Mobile", viewport at
// most 760 CSS px wide), every scenario valid, not headless, the report versioned in docs/perf/ with
// its SHA-256 (the file hash itself is checked by tools/validate-registry.mjs and the tests).
// A phone in Desktop-site mode (desktop UA, wide viewport) never counts as the mobile run.
export const MEASURED_PERFORMANCE_CRITERION = 'measured-performance';
export const MOBILE_MAX_VIEWPORT_PX = 760;
const MEASURED_ROLES = Object.freeze(['desktop', 'mobile', 'mobile-desktop-site']);

const runUsable = (run) => run?.headless === false && run?.allScenariosValid === true
  && typeof run?.file === 'string' && /^docs\/perf\/[\w.-]+\.json$/.test(run.file) && /^[0-9a-f]{64}$/.test(run?.sha256 || '');

export function isMobileRun(run) {
  const ua = String(run?.userAgent || '');
  return runUsable(run) && /(Android|iPhone)/.test(ua) && /Mobile/.test(ua)
    && Array.isArray(run.viewport) && run.viewport[0] <= MOBILE_MAX_VIEWPORT_PX;
}

export function isGtx1650DesktopRun(run) {
  return runUsable(run) && run.role === 'desktop' && /GTX 1650/.test(String(run.device || '')) && !/Mobile/.test(String(run.userAgent || ''));
}

// LOT 52: status 'development' is honest only for an observatory that has code in src/ (a module, an adapter or a
// route) or roadmap.progress > 0; a scoped idea without either is 'research' (or 'planned'). Checked by
// tests/lot52-statuses.test.js against the repository.
// LOT 28 (prepared for Living Earth; no criterion ticked by it): criterion "mobile" = a real-phone
// run in the mobile layout (isMobileRun) whose layout checks all passed (report field "layout").
export const MOBILE_LAYOUT_CRITERION = 'mobile';
export function isMobileLayoutRun(run) {
  return isMobileRun(run) && run.layoutAllPass === true;
}

/**
 * LOT 55: the registry entry of a measured run against its report file (read by tools/validate-registry.mjs, which
 * also checks the SHA-256). The contract above trusts the entry's fields (userAgent, viewport, headless,
 * allScenariosValid, layoutAllPass); here each one must equal the report, and the report must pass the validator of
 * its schema (`validators`: schema prefix -> validate(report) -> string[]). A schema without a validator is refused.
 * Generic: the same rule for every observatory (Himalaya, Earth, Protein). Returns the problems (empty = consistent).
 */
export function measuredRunReportErrors(run, report, validators = {}) {
  const errors = [];
  const need = (cond, message) => { if (!cond) errors.push(message); };
  if (!report || typeof report !== 'object') return ['report is not a JSON object'];
  const prefix = Object.keys(validators).find((p) => String(report.schema || '').startsWith(p));
  need(Boolean(prefix), `no validator for schema ${report.schema}`);
  if (prefix) for (const problem of validators[prefix](report)) errors.push(`schema: ${problem}`);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  need(run.userAgent === report.device?.userAgent, 'userAgent differs from device.userAgent');
  need(same(run.viewport, report.device?.viewport), 'viewport differs from device.viewport');
  need(run.headless === report.environment?.headless, 'headless differs from environment.headless');
  need(run.createdAt === report.createdAt, 'createdAt differs from the report');
  need(run.device === report.device?.gpuRenderer, 'device differs from device.gpuRenderer');
  const scenarios = Array.isArray(report.scenarios) ? report.scenarios : [];
  need(run.allScenariosValid === (scenarios.length > 0 && scenarios.every((s) => s.valid === true)), 'allScenariosValid differs from the scenarios of the report');
  if ('layoutAllPass' in run) need(typeof report.layout?.allPass === 'boolean' && run.layoutAllPass === report.layout.allPass, 'layoutAllPass differs from layout.allPass');
  return errors;
}

export function measuredPerformanceStatus(runs = []) {
  const desktop = runs.some(isGtx1650DesktopRun);
  const mobile = runs.some(isMobileRun);
  return Object.freeze({ desktop, mobile, done: desktop && mobile });
}

export function validateObservatoryModule(moduleDefinition, {
  taxonomy,
  sourceDefinitions = {},
  capabilityDefinitions = {},
  observatoryCapabilities = {},
  observatoryCapabilityEvidence = {},
  observatoryCapabilityLimits = {},
  observatoryMeasured = {},
} = {}) {
  const errors = [];
  const warnings = [];
  const module = moduleDefinition || {};
  const families = createLookup(taxonomy?.families);
  const scales = createLookup(taxonomy?.scales);
  const axes = createLookup(taxonomy?.scaleAxes);
  const conceptualScales = new Map((taxonomy?.conceptualScales || []).map((item) => [item.id, item]));
  const statuses = createLookup(taxonomy?.statuses);
  const representations = createLookup(taxonomy?.representations);

  REQUIRED_FIELDS.forEach((field) => {
    if (module[field] === undefined || module[field] === null) {
      errors.push(issue('error', 'missing-field', `Missing required module field: ${field}.`, field));
    }
  });

  if (!hasText(module.id)) errors.push(issue('error', 'invalid-id', 'Module id must be a non-empty string.', 'id'));
  if (!hasText(module.title)) errors.push(issue('error', 'invalid-title', 'Module title must be a non-empty string.', 'title'));
  if (!families.has(module.family)) errors.push(issue('error', 'unknown-family', `Unknown family: ${module.family}.`, 'family'));
  if (!scales.has(module.scale)) errors.push(issue('error', 'unknown-scale', `Unknown scale: ${module.scale}.`, 'scale'));
  if (!axes.has(module.scaleAxis)) errors.push(issue('error', 'unknown-scale-axis', `Unknown scale axis: ${module.scaleAxis}.`, 'scaleAxis'));
  if (!statuses.has(module.status)) errors.push(issue('error', 'unknown-status', `Unknown status: ${module.status}.`, 'status'));

  if (!Array.isArray(module.representations) || module.representations.length === 0) {
    errors.push(issue('error', 'invalid-representations', 'Module representations must be a non-empty array.', 'representations'));
  } else {
    module.representations.forEach((representation) => {
      if (!representations.has(representation)) {
        errors.push(issue('error', 'unknown-representation', `Unknown representation: ${representation}.`, 'representations'));
      }
    });
  }

  if (!Array.isArray(module.sources)) {
    errors.push(issue('error', 'invalid-sources', 'Module sources must be an array.', 'sources'));
  } else {
    module.sources.forEach((sourceId) => {
      if (!sourceDefinitions[sourceId]) {
        errors.push(issue('error', 'unknown-source', `Unknown source: ${sourceId}.`, 'sources'));
      }
    });
  }

  if (module.scaleAxis === 'physical' && module.conceptualScale) {
    warnings.push(issue('warning', 'physical-conceptual-scale', 'A physical-scale module should not declare a conceptual scale.', 'conceptualScale'));
  }

  if (module.scaleAxis !== 'physical') {
    const conceptualDefinition = conceptualScales.get(module.conceptualScale);
    if (!conceptualDefinition) {
      errors.push(issue('error', 'missing-conceptual-scale', 'A non-physical module needs a known conceptual scale.', 'conceptualScale'));
    } else if (conceptualDefinition.axis !== module.scaleAxis) {
      errors.push(issue('error', 'mismatched-conceptual-axis', 'Conceptual scale does not belong to the declared scale axis.', 'conceptualScale'));
    }
  }

  if (module.status === 'live' && !hasText(module.route)) {
    errors.push(issue('error', 'missing-live-route', 'A live module must declare an active route.', 'route'));
  }
  // `development` may expose a route (an observatory being built in the open);
  // planned / research records keep the warning.
  if (module.status !== 'live' && module.status !== 'development' && module.route) {
    warnings.push(issue('warning', 'future-route', 'A non-live module declares a route; keep it disabled until the observatory is ready.', 'route'));
  }
  if (module.gateway?.enabled && module.status !== 'live') {
    errors.push(issue('error', 'gateway-non-live', 'Only live modules may be enabled in the gateway.', 'gateway'));
  }

  // Lot 16: a roadmap with criteria carries only the computed progress.
  const roadmap = module.roadmap;
  if (roadmap && roadmap.criteria !== undefined) {
    const criteria = roadmap.criteria;
    if (!Array.isArray(criteria) || criteria.length === 0 || criteria.some((item) => !hasText(item?.id) || !hasText(item?.label) || typeof item?.done !== 'boolean')) {
      errors.push(issue('error', 'invalid-progress-criteria', 'Progress criteria must be a non-empty list of { id, label, done }.', 'roadmap'));
    } else {
      const computed = Math.round((100 * criteria.filter((item) => item.done).length) / criteria.length);
      if (roadmap.progressSource !== 'criteria' || roadmap.progress !== computed) {
        errors.push(issue('error', 'manual-progress-with-criteria', `Progress must be computed from the criteria (${computed}), not written by hand.`, 'roadmap'));
      }
    }
  } else if (roadmap?.progressSource === 'criteria') {
    errors.push(issue('error', 'criteria-progress-without-criteria', 'A computed progress needs its criteria.', 'roadmap'));
  }

  const capabilities = observatoryCapabilities[module.id] || [];
  if (!Array.isArray(capabilities)) {
    errors.push(issue('error', 'invalid-capabilities', 'Observatory capabilities must be an array.', 'capabilities'));
  } else {
    capabilities.forEach((capabilityId) => {
      if (!capabilityDefinitions[capabilityId]) {
        errors.push(issue('error', 'unknown-capability', `Unknown capability: ${capabilityId}.`, 'capabilities'));
      }
    });
  }

  // LOT 20: measured runs (structure) and the measured-performance criterion.
  const measured = observatoryMeasured[module.id] || [];
  if (!Array.isArray(measured)) {
    errors.push(issue('error', 'invalid-measured-runs', 'Measured runs must be an array.', 'measured'));
  } else {
    measured.forEach((run, index) => {
      if (!MEASURED_ROLES.includes(run?.role) || !hasText(run?.device) || !hasText(run?.browser) || !hasText(run?.date)
        || !/^docs\/perf\/[\w.-]+\.json$/.test(run?.file || '') || !/^[0-9a-f]{64}$/.test(run?.sha256 || '')) {
        errors.push(issue('error', 'invalid-measured-run', `Measured run ${index} needs role, device, browser, date, a docs/perf/ file and its SHA-256.`, 'measured'));
      }
    });
    const criterion = Array.isArray(roadmap?.criteria) ? roadmap.criteria.find((item) => item?.id === MEASURED_PERFORMANCE_CRITERION) : null;
    if (criterion?.done === true) {
      const status = measuredPerformanceStatus(measured);
      if (!status.done) {
        errors.push(issue('error', 'measured-performance-without-runs', `Criterion ${MEASURED_PERFORMANCE_CRITERION} is done without ${[status.desktop ? null : 'a valid GTX 1650 desktop run', status.mobile ? null : 'a valid real-phone run in the mobile layout'].filter(Boolean).join(' and ')}.`, 'roadmap'));
      }
    }
    const mobileCriterion = Array.isArray(roadmap?.criteria) ? roadmap.criteria.find((item) => item?.id === MOBILE_LAYOUT_CRITERION) : null;
    if (mobileCriterion?.done === true && !measured.some(isMobileLayoutRun)) {
      errors.push(issue('error', 'mobile-without-layout-run', `Criterion ${MOBILE_LAYOUT_CRITERION} is done without a real-phone run in the mobile layout whose layout checks all passed.`, 'roadmap'));
    }
  }

  // Optional limits (LOT 17): only for declared capabilities, as non-empty text.
  const limits = observatoryCapabilityLimits[module.id];
  if (limits && Array.isArray(capabilities)) {
    Object.entries(limits).forEach(([capabilityId, text]) => {
      if (!capabilities.includes(capabilityId)) errors.push(issue('error', 'limits-without-capability', `Limits for undeclared capability: ${capabilityId}.`, 'capabilities'));
      if (!hasText(text)) errors.push(issue('error', 'invalid-capability-limits', `Capability limits must be text: ${capabilityId}.`, 'capabilities'));
    });
  }

  // Optional evidence map: no claimed capability without a registered source.
  const evidence = observatoryCapabilityEvidence[module.id];
  if (evidence && Array.isArray(capabilities)) {
    capabilities.forEach((capabilityId) => {
      const sources = evidence[capabilityId]?.sources;
      if (!Array.isArray(sources) || sources.length === 0) {
        errors.push(issue('error', 'capability-without-source', `Capability ${capabilityId} names no registered source.`, 'capabilities'));
      }
    });
    Object.entries(evidence).forEach(([capabilityId, entry]) => {
      if (!capabilities.includes(capabilityId)) {
        errors.push(issue('error', 'evidence-without-capability', `Evidence for undeclared capability: ${capabilityId}.`, 'capabilities'));
      }
      (entry?.sources || []).forEach((sourceId) => {
        if (!sourceDefinitions[sourceId]) {
          errors.push(issue('error', 'unknown-evidence-source', `Unknown source in capability evidence: ${sourceId}.`, 'capabilities'));
        } else if (!Array.isArray(module.sources) || !module.sources.includes(sourceId)) {
          errors.push(issue('error', 'undeclared-evidence-source', `Capability evidence source ${sourceId} is not declared by the observatory.`, 'capabilities'));
        }
      });
    });
  }

  return Object.freeze({
    id: module.id || null,
    valid: errors.length === 0,
    errors: Object.freeze(errors),
    warnings: Object.freeze(warnings),
  });
}

export function validateObservatoryRegistry(modules, options = {}) {
  const ids = new Set();
  const reports = (modules || []).map((module) => {
    const report = validateObservatoryModule(module, options);
    const duplicate = ids.has(module?.id);
    if (module?.id) ids.add(module.id);
    if (!duplicate) return report;

    return Object.freeze({
      ...report,
      valid: false,
      errors: Object.freeze([
        ...report.errors,
        issue('error', 'duplicate-id', `Duplicate observatory id: ${module.id}.`, 'id'),
      ]),
    });
  });
  // Parent/child (one level): a child names an existing top-level observatory
  // and is never a gateway (hero) portal; it is entered from its parent.
  const byId = new Map((modules || []).filter((module) => module?.id).map((module) => [module.id, module]));
  const hierarchyIssues = new Map();
  (modules || []).forEach((module) => {
    if (module?.parent === undefined || module?.parent === null) return;
    const found = [];
    const parent = byId.get(module.parent);
    if (module.parent === module.id) {
      found.push(issue('error', 'self-parent', `Observatory ${module.id} cannot be its own parent.`, 'parent'));
    } else if (!parent) {
      found.push(issue('error', 'unknown-parent', `Unknown parent observatory: ${module.parent}.`, 'parent'));
    } else if (parent.parent !== undefined && parent.parent !== null) {
      found.push(issue('error', 'nested-parent', `Parent ${module.parent} is itself a child; only one level is allowed.`, 'parent'));
    }
    if (module.gateway?.enabled) {
      found.push(issue('error', 'gateway-child', `Child observatory ${module.id} cannot be a gateway portal; it is entered from its parent.`, 'gateway'));
    }
    if (found.length) hierarchyIssues.set(module, found);
  });
  if (hierarchyIssues.size) {
    reports.forEach((report, index) => {
      const found = hierarchyIssues.get(modules[index]);
      if (!found) return;
      reports[index] = Object.freeze({ ...report, valid: false, errors: Object.freeze([...report.errors, ...found]) });
    });
  }

  const errors = reports.flatMap((report) => report.errors.map((entry) => ({ ...entry, moduleId: report.id })));
  const warnings = reports.flatMap((report) => report.warnings.map((entry) => ({ ...entry, moduleId: report.id })));

  return Object.freeze({
    version: OBSERVATORY_CONTRACT_VERSION,
    valid: errors.length === 0,
    modules: Object.freeze(reports),
    errors: Object.freeze(errors),
    warnings: Object.freeze(warnings),
  });
}
