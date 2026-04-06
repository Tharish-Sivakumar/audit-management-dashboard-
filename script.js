/* =============================================
   AuditIQ — Enterprise Audit Dashboard Script
   ============================================= */

'use strict';

// =============================================
// STATE
// =============================================
const state = {
  audits: [],
  currentAuditId: null,
  charts: {},
  theme: 'dark'
};

// =============================================
// COLOR PALETTE
// =============================================
const COLORS = {
  blue: '#2563eb', blueLight: '#3b82f6', blueDim: 'rgba(37,99,235,0.15)',
  green: '#10b981', greenDim: 'rgba(16,185,129,0.15)',
  yellow: '#f59e0b', yellowDim: 'rgba(245,158,11,0.15)',
  red: '#ef4444', redDim: 'rgba(239,68,68,0.15)',
  purple: '#8b5cf6', purpleDim: 'rgba(139,92,246,0.15)',
  orange: '#f97316',
  grid: 'rgba(255,255,255,0.06)',
  gridLight: 'rgba(0,0,0,0.06)'
};

const AVATAR_COLORS = ['#2563eb','#7c3aed','#db2777','#d97706','#059669','#0891b2','#dc2626','#65a30d'];

// =============================================
// CHART.JS GLOBAL DEFAULTS
// =============================================
function setChartDefaults() {
  const isDark = state.theme === 'dark';
  Chart.defaults.color = isDark ? '#64748b' : '#94a3b8';
  Chart.defaults.borderColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
  Chart.defaults.font.family = "'DM Sans', sans-serif";
  Chart.defaults.font.size = 12;
}

// =============================================
// NAVIGATION
// =============================================
function navigate(page) {
  document.querySelectorAll('.page').forEach(p => p.classList.add('hidden'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));

  const target = document.getElementById('page-' + page);
  if (target) target.classList.remove('hidden');

  const navItem = document.querySelector(`[data-page="${page}"]`);
  if (navItem) navItem.classList.add('active');

  const labels = {
    dashboard: 'Dashboard', companies: 'Companies', newAudit: 'New Audit',
    currentAudit: 'Current Audit', reports: 'Reports'
  };
  document.getElementById('pageBreadcrumb').textContent = labels[page] || page;

  if (page === 'dashboard') renderDashboard();
  if (page === 'companies') renderCompanies();
  if (page === 'reports') renderReports();
  if (page === 'currentAudit' && state.currentAuditId) renderCurrentAudit(state.currentAuditId);

  window.scrollTo(0, 0);
}

function toggleSidebar() {
  const sidebar = document.getElementById('sidebar');
  sidebar.classList.toggle('mobile-open');
  sidebar.classList.toggle('collapsed');
}

document.getElementById('sidebarToggle').addEventListener('click', () => {
  document.getElementById('sidebar').classList.toggle('collapsed');
});

// =============================================
// THEME
// =============================================
function toggleTheme() {
  state.theme = state.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', state.theme);
  const sun = document.getElementById('themeIconSun');
  const moon = document.getElementById('themeIconMoon');
  if (state.theme === 'light') {
    sun.style.display = 'none'; moon.style.display = '';
    document.querySelector('.theme-toggle .nav-label').textContent = 'Light Mode';
  } else {
    sun.style.display = ''; moon.style.display = 'none';
    document.querySelector('.theme-toggle .nav-label').textContent = 'Dark Mode';
  }
  setChartDefaults();
  destroyAllCharts();
  if (state.currentAuditId) renderCurrentAudit(state.currentAuditId, true);
}

// =============================================
// TOAST NOTIFICATIONS
// =============================================
function showToast(message, type = 'info', duration = 3500) {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `<div class="toast-dot"></div><span>${message}</span>`;
  container.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('out');
    setTimeout(() => toast.remove(), 300);
  }, duration);
}

// =============================================
// LOADING
// =============================================
function showLoading() { document.getElementById('loadingOverlay').classList.remove('hidden'); }
function hideLoading() { document.getElementById('loadingOverlay').classList.add('hidden'); }

// =============================================
// FILE HANDLING
// =============================================
function handleDragOver(e) {
  e.preventDefault();
  document.getElementById('uploadZone').classList.add('dragover');
}

function handleDragLeave(e) {
  document.getElementById('uploadZone').classList.remove('dragover');
}

function handleDrop(e) {
  e.preventDefault();
  document.getElementById('uploadZone').classList.remove('dragover');
  const file = e.dataTransfer.files[0];
  if (file) processFile(file);
}

function handleFileSelect(event) {
  const file = event.target.files[0];
  if (file) processFile(file);
}

let parsedFileData = null;

function processFile(file) {
  const allowedTypes = ['text/csv', 'application/json', 'text/plain'];
  const ext = file.name.split('.').pop().toLowerCase();
  if (!['csv','json'].includes(ext)) {
    showToast('Please upload a CSV or JSON file', 'error');
    return;
  }

  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      if (ext === 'json') {
        parsedFileData = JSON.parse(e.target.result);
      } else {
        parsedFileData = parseCSV(e.target.result);
      }
      const fn = document.getElementById('uploadFileName');
      fn.textContent = `✓  ${file.name}`;
      fn.classList.remove('hidden');
      showToast(`File loaded: ${file.name}`, 'success');
    } catch(err) {
      showToast('Failed to parse file. Check format and try again.', 'error');
    }
  };
  reader.readAsText(file);
}

function parseCSV(text) {
  const lines = text.trim().split('\n');
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map(h => h.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_'));
  return lines.slice(1).map(line => {
    const vals = line.split(',').map(v => v.trim());
    const obj = {};
    headers.forEach((h, i) => obj[h] = vals[i] || '');
    return obj;
  });
}

// =============================================
// DATA ENGINE — CORE
// =============================================
function analyzeData(rawData, formData) {
  const data = Array.isArray(rawData) ? rawData : (rawData ? [rawData] : []);
  const estimated = [];

  // Helper: extract numeric value from various field names
  function extract(keys, fallback, label) {
    for (const k of keys) {
      const matches = data.filter(row => row[k] !== undefined && row[k] !== '');
      if (matches.length > 0) {
        const vals = matches.map(r => parseFloat(r[k])).filter(n => !isNaN(n));
        if (vals.length > 0) return avg(vals);
      }
    }
    estimated.push(label);
    return fallback;
  }

  // PERFORMANCE
  const outputAchievement = extract(['output_achievement','output_pct','achievement','production_rate'], rand(55,90), 'Output Achievement');
  const efficiency = extract(['efficiency','efficiency_pct','operational_efficiency','eff'], rand(50,88), 'Efficiency');
  const productivity = extract(['productivity','productivity_index','prod_index'], rand(0.5,1.2), 'Productivity Index');
  const utilization = extract(['utilization','utilization_pct','resource_utilization'], rand(55,92), 'Resource Utilization');
  const downtime = extract(['downtime','downtime_pct','downtime_hours'], rand(5,30), 'Downtime Impact');
  const quality = extract(['quality','quality_score','defect_rate'], rand(60,95), 'Quality');
  const speed = extract(['speed','throughput','processing_speed'], rand(55,90), 'Speed');
  const reliability = extract(['reliability','uptime','system_reliability'], rand(65,95), 'Reliability');

  // COMPLIANCE
  const complianceScore = extract(['compliance_score','compliance_rate','compliance'], rand(55,95), 'Compliance Score');
  const isoCompliance = extract(['iso_compliance','iso_score','iso'], rand(40,100), 'ISO Compliance');
  const gdprCompliance = extract(['gdpr_compliance','gdpr_score','gdpr'], rand(40,100), 'GDPR Compliance');
  const hipaaCompliance = extract(['hipaa_compliance','hipaa_score','hipaa'], rand(40,100), 'HIPAA Compliance');
  const auditFrequency = extract(['audit_frequency','audit_count','frequency'], rand(1,12), 'Audit Frequency');

  // SECURITY
  const securityScore = extract(['security_score','security_rating','sec_score'], rand(45,95), 'Security Score');
  const incidents = extract(['incidents','security_incidents','incident_count'], rand(0,25), 'Security Incidents');
  const vulnerabilities = extract(['vulnerabilities','vuln_count','security_gaps'], rand(0,40), 'Vulnerabilities');
  const controlsScore = extract(['controls_score','security_controls','controls'], rand(50,95), 'Security Controls');
  const patchCompliance = extract(['patch_compliance','patch_rate','patching'], rand(40,100), 'Patch Compliance');
  const encryptionScore = extract(['encryption','encryption_score','data_encryption'], rand(50,100), 'Encryption');
  const accessControl = extract(['access_control','iam_score','access_mgmt'], rand(55,100), 'Access Control');

  // OPERATIONS
  const opsEfficiency = extract(['ops_efficiency','operational_score','operations'], rand(50,90), 'Ops Efficiency');
  const processAdherence = extract(['process_adherence','process_score','sop_compliance'], rand(50,95), 'Process Adherence');
  const resourceOptimization = extract(['resource_optimization','resource_score'], rand(45,90), 'Resource Optimization');
  const opsDowntime = extract(['ops_downtime','operational_downtime','system_downtime'], rand(3,25), 'Ops Downtime');

  // RISK
  const riskScore = extract(['risk_score','risk_level_score','risk'], rand(15,85), 'Risk Score');
  const financialRisk = extract(['financial_risk','fin_risk'], rand(10,80), 'Financial Risk');
  const operationalRisk = extract(['operational_risk','ops_risk'], rand(10,80), 'Operational Risk');
  const complianceRisk = extract(['compliance_risk','comp_risk'], rand(10,80), 'Compliance Risk');
  const cyberRisk = extract(['cyber_risk','it_risk','cyber'], rand(10,80), 'Cyber Risk');

  // ---- KPI CALCULATIONS ----
  const clamp = (v, min=0, max=100) => Math.min(max, Math.max(min, v));

  const perfScore = clamp((efficiency * 0.3 + outputAchievement * 0.3 + utilization * 0.2 + (100 - downtime) * 0.2));
  const compScore = clamp(complianceScore);
  const secScore = clamp(securityScore);
  const riskLevel = clamp(riskScore);

  // Weighted audit score
  const auditScore = clamp(
    perfScore * 0.30 +
    compScore * 0.30 +
    secScore * 0.20 +
    (100 - riskLevel) * 0.20
  );

  // Time series (12 months simulated or from data)
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const timeSeriesEfficiency = months.map(() => clamp(efficiency + rand(-12, 12)));
  const timeSeriesDowntime = months.map(() => clamp(downtime + rand(-8, 8), 0, 50));
  const timeSeriesOutput = months.map(() => clamp(outputAchievement + rand(-10, 10)));
  const timeSeriesIncidents = months.map(() => Math.max(0, Math.round(incidents + rand(-3, 3))));

  const plannedOutput = months.map(() => Math.round(rand(80, 120)));
  const actualOutput = plannedOutput.map(p => Math.round(p * (outputAchievement / 100) + rand(-5, 5)));

  // Performance status
  let perfStatus;
  if (perfScore >= 85) perfStatus = { label: 'Excellent', color: 'green' };
  else if (perfScore >= 70) perfStatus = { label: 'Good', color: 'blue' };
  else if (perfScore >= 55) perfStatus = { label: 'Moderate', color: 'yellow' };
  else perfStatus = { label: 'Poor', color: 'red' };

  // Risk label
  let riskLabel;
  if (riskLevel < 25) riskLabel = 'Low';
  else if (riskLevel < 50) riskLabel = 'Medium';
  else if (riskLevel < 75) riskLabel = 'High';
  else riskLabel = 'Critical';

  return {
    id: 'audit_' + Date.now(),
    timestamp: new Date().toISOString(),
    form: formData,
    estimated,
    kpis: {
      auditScore: Math.round(auditScore),
      performance: Math.round(perfScore),
      compliance: Math.round(compScore),
      security: Math.round(secScore),
      riskLevel: Math.round(riskLevel),
      riskLabel
    },
    performance: {
      efficiency: Math.round(efficiency),
      productivity: +productivity.toFixed(2),
      utilization: Math.round(utilization),
      downtime: Math.round(downtime),
      outputAchievement: Math.round(outputAchievement),
      quality: Math.round(quality),
      speed: Math.round(speed),
      reliability: Math.round(reliability),
      status: perfStatus,
      timeSeries: { months, efficiency: timeSeriesEfficiency, downtime: timeSeriesDowntime, output: timeSeriesOutput },
      planned: plannedOutput,
      actual: actualOutput,
      breakdown: {
        departments: [
          { name: 'Operations', value: Math.round(rand(55, 95)) },
          { name: 'Finance', value: Math.round(rand(55, 95)) },
          { name: 'IT', value: Math.round(rand(55, 95)) },
          { name: 'HR', value: Math.round(rand(55, 95)) },
          { name: 'Logistics', value: Math.round(rand(55, 95)) }
        ],
        time: [
          { name: 'Q1', value: Math.round(rand(55, 95)) },
          { name: 'Q2', value: Math.round(rand(55, 95)) },
          { name: 'Q3', value: Math.round(rand(55, 95)) },
          { name: 'Q4', value: Math.round(rand(55, 95)) }
        ],
        resources: [
          { name: 'Human Capital', value: Math.round(rand(55, 95)) },
          { name: 'Technology', value: Math.round(rand(55, 95)) },
          { name: 'Infrastructure', value: Math.round(rand(55, 95)) },
          { name: 'Budget', value: Math.round(rand(55, 95)) }
        ]
      }
    },
    compliance: {
      score: Math.round(compScore),
      iso: Math.round(isoCompliance),
      gdpr: Math.round(gdprCompliance),
      hipaa: Math.round(hipaaCompliance),
      auditFrequency: Math.round(auditFrequency),
      statuses: {
        compliant: Math.round(compScore * 0.6),
        partial: Math.round(compScore * 0.25),
        nonCompliant: Math.round(100 - compScore * 0.85),
        notApplicable: Math.round(rand(3, 10))
      },
      standards: [
        { name: 'ISO 27001', score: Math.round(isoCompliance) },
        { name: 'GDPR', score: Math.round(gdprCompliance) },
        { name: 'HIPAA', score: Math.round(hipaaCompliance) },
        { name: 'SOC 2', score: Math.round(rand(40, 100)) },
        { name: 'PCI DSS', score: Math.round(rand(40, 100)) }
      ],
      gaps: generateComplianceGaps(compScore)
    },
    security: {
      score: Math.round(secScore),
      incidents: Math.round(incidents),
      vulnerabilities: Math.round(vulnerabilities),
      controls: Math.round(controlsScore),
      patchCompliance: Math.round(patchCompliance),
      encryption: Math.round(encryptionScore),
      accessControl: Math.round(accessControl),
      riskDistribution: {
        critical: Math.round(rand(5, 25)),
        high: Math.round(rand(10, 30)),
        medium: Math.round(rand(20, 40)),
        low: Math.round(rand(20, 40))
      },
      incidentTrend: months.map(() => Math.max(0, Math.round(incidents + rand(-3, 3)))),
      controlsBreakdown: [
        { name: 'Access Ctrl', score: Math.round(accessControl) },
        { name: 'Encryption', score: Math.round(encryptionScore) },
        { name: 'Patch Mgmt', score: Math.round(patchCompliance) },
        { name: 'Monitoring', score: Math.round(rand(40, 95)) },
        { name: 'Incident Resp', score: Math.round(rand(40, 95)) }
      ]
    },
    operations: {
      metrics: [
        { name: 'Efficiency', value: Math.round(opsEfficiency) },
        { name: 'Process Adh.', value: Math.round(processAdherence) },
        { name: 'Resource Opt.', value: Math.round(resourceOptimization) },
        { name: 'Throughput', value: Math.round(rand(50, 95)) },
        { name: 'Quality Idx', value: Math.round(rand(55, 95)) }
      ],
      downtime: months.map(() => Math.max(0, +(opsDowntime + rand(-5, 5)).toFixed(1)))
    },
    risk: {
      score: Math.round(riskLevel),
      label: riskLabel,
      financial: Math.round(financialRisk),
      operational: Math.round(operationalRisk),
      compliance: Math.round(complianceRisk),
      cyber: Math.round(cyberRisk)
    },
    insights: generateInsights({ auditScore, perfScore, compScore, secScore, riskLevel, efficiency, downtime, incidents, vulnerabilities, complianceScore })
  };
}

function generateComplianceGaps(score) {
  const allGaps = [
    { name: 'Data Protection', status: 'gap', icon: '🔒' },
    { name: 'Access Review', status: 'gap', icon: '👤' },
    { name: 'Risk Assessment', status: 'partial', icon: '⚡' },
    { name: 'Policy Updates', status: 'partial', icon: '📋' },
    { name: 'Training', status: 'compliant', icon: '🎓' },
    { name: 'Audit Trail', status: 'compliant', icon: '📝' },
    { name: 'Vendor Mgmt', status: score < 70 ? 'gap' : 'partial', icon: '🤝' },
    { name: 'Incident Plan', status: score < 60 ? 'gap' : 'compliant', icon: '🚨' }
  ];
  return allGaps;
}

function generateInsights({ auditScore, perfScore, compScore, secScore, riskLevel, efficiency, downtime, incidents, vulnerabilities, complianceScore }) {
  const insights = [];

  if (efficiency < 65) insights.push({ priority: 'high', title: 'Low Operational Efficiency', desc: `Efficiency at ${Math.round(efficiency)}% — significantly below target. Review workflow processes and identify bottlenecks.`, recommendation: 'Conduct process mapping, automate manual steps, reassign underutilized resources.' });
  if (downtime > 20) insights.push({ priority: 'high', title: 'Excessive Downtime Impact', desc: `Downtime impact at ${Math.round(downtime)}% — reducing productivity and revenue potential.`, recommendation: 'Implement predictive maintenance, improve redundancy, set uptime SLAs.' });
  if (secScore < 60) insights.push({ priority: 'high', title: 'Critical Security Vulnerabilities', desc: `Security score ${Math.round(secScore)}/100 indicates significant exposure. Immediate remediation required.`, recommendation: 'Patch all critical vulnerabilities, enable MFA, conduct penetration testing.' });
  if (riskLevel > 70) insights.push({ priority: 'high', title: 'Elevated Risk Profile', desc: `Overall risk level at ${Math.round(riskLevel)}% poses significant threat to operations.`, recommendation: 'Activate risk mitigation plan, increase monitoring frequency, notify stakeholders.' });
  if (compScore < 70) insights.push({ priority: 'medium', title: 'Compliance Gaps Detected', desc: `Compliance score at ${Math.round(compScore)}% — below industry benchmark of 80%.`, recommendation: 'Schedule immediate compliance review, assign dedicated compliance officer.' });
  if (incidents > 10) insights.push({ priority: 'medium', title: 'High Security Incident Rate', desc: `${Math.round(incidents)} incidents recorded — above acceptable threshold.`, recommendation: 'Review incident response procedures, enhance detection capabilities.' });
  if (vulnerabilities > 20) insights.push({ priority: 'medium', title: 'Unpatched Vulnerabilities', desc: `${Math.round(vulnerabilities)} open vulnerabilities need attention.`, recommendation: 'Prioritize patching by severity, implement automated patch management.' });
  if (auditScore < 75 && auditScore >= 60) insights.push({ priority: 'medium', title: 'Audit Score Below Benchmark', desc: `Overall audit score ${Math.round(auditScore)}/100 — room for improvement across multiple dimensions.`, recommendation: 'Focus on top three KPI areas, set quarterly improvement targets.' });
  if (perfScore >= 80 && compScore >= 80) insights.push({ priority: 'low', title: 'Strong Core Performance', desc: 'Performance and compliance are both strong. Maintain current practices.', recommendation: 'Document best practices, use as template for other departments.' });
  if (efficiency >= 80) insights.push({ priority: 'low', title: 'Optimize Resource Allocation', desc: 'Good efficiency — further optimization possible through resource reallocation.', recommendation: 'Review resource distribution, consider cross-training programs.' });
  if (insights.length === 0) insights.push({ priority: 'low', title: 'Performing Within Acceptable Range', desc: 'All metrics within acceptable range. Continue monitoring.', recommendation: 'Maintain current practices and schedule next audit in 90 days.' });

  return insights;
}

// =============================================
// FORM SUBMISSION
// =============================================
function submitAudit(event) {
  event.preventDefault();

  const formData = {
    companyName: document.getElementById('companyName').value.trim(),
    location: document.getElementById('companyLocation').value.trim(),
    industry: document.getElementById('companyIndustry').value,
    auditType: document.getElementById('auditType').value,
    auditorName: document.getElementById('auditorName').value.trim(),
    auditorRole: document.getElementById('auditorRole').value.trim(),
    auditDate: document.getElementById('auditDate').value
  };

  if (!formData.companyName || !formData.industry || !formData.auditType) {
    showToast('Please fill all required fields', 'error');
    return;
  }

  showLoading();

  setTimeout(() => {
    const auditResult = analyzeData(parsedFileData || [], formData);
    state.audits.push(auditResult);
    state.currentAuditId = auditResult.id;
    hideLoading();
    updateTopbarStats();
    updateBadge();
    resetForm();
    showToast(`Audit for ${formData.companyName} generated successfully!`, 'success', 4000);
    navigate('currentAudit');
  }, 2200);
}

function resetForm() {
  document.getElementById('auditForm').reset();
  parsedFileData = null;
  document.getElementById('uploadFileName').classList.add('hidden');
  document.getElementById('dataFile').value = '';
}

// =============================================
// SAMPLE FORMAT MODAL
// =============================================
function showSampleFormat(e) {
  e.preventDefault();
  const sample = {
    efficiency: 78.5,
    output_achievement: 82.0,
    utilization: 71.0,
    downtime: 12.5,
    productivity_index: 0.94,
    compliance_score: 85.0,
    iso_compliance: 78.0,
    gdpr_compliance: 90.0,
    security_score: 72.0,
    incidents: 5,
    vulnerabilities: 12,
    controls_score: 80.0,
    risk_score: 35.0,
    financial_risk: 28.0,
    operational_risk: 40.0
  };
  document.getElementById('sampleFormatCode').textContent =
    'CSV Format:\n' + Object.keys(sample).join(',') + '\n' + Object.values(sample).join(',') +
    '\n\nJSON Format:\n' + JSON.stringify(sample, null, 2);
  document.getElementById('sampleModal').classList.remove('hidden');
}

function closeSampleModal() {
  document.getElementById('sampleModal').classList.add('hidden');
}

// =============================================
// DASHBOARD PAGE
// =============================================
function renderDashboard() {
  const empty = document.getElementById('dashboardEmpty');
  const content = document.getElementById('dashboardContent');

  if (state.audits.length === 0) {
    empty.classList.remove('hidden');
    content.classList.add('hidden');
    return;
  }

  empty.classList.add('hidden');
  content.classList.remove('hidden');

  const avg = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
  const scores = state.audits.map(a => a.kpis.auditScore);
  const avgScore = Math.round(avg(scores));
  const avgPerf = Math.round(avg(state.audits.map(a => a.kpis.performance)));
  const avgComp = Math.round(avg(state.audits.map(a => a.kpis.compliance)));
  const avgSec = Math.round(avg(state.audits.map(a => a.kpis.security)));
  const highRisk = state.audits.filter(a => ['High','Critical'].includes(a.kpis.riskLabel)).length;

  const kpiRow = document.getElementById('dashKpiRow');
  kpiRow.innerHTML = '';
  [
    { label: 'Total Audits', value: state.audits.length, suffix: '', color: 'blue', sub: 'Across all companies' },
    { label: 'Avg Audit Score', value: avgScore, suffix: '', color: getScoreColor(avgScore), sub: 'Weighted score' },
    { label: 'Avg Performance', value: avgPerf, suffix: '%', color: getScoreColor(avgPerf), sub: 'Operational efficiency' },
    { label: 'Avg Compliance', value: avgComp, suffix: '%', color: getScoreColor(avgComp), sub: 'Standards adherence' },
    { label: 'High Risk', value: highRisk, suffix: '', color: highRisk > 0 ? 'red' : 'green', sub: 'Audits needing attention' }
  ].forEach((kpi, i) => kpiRow.appendChild(makeKpiCard(kpi, i)));

  // Score distribution chart
  destroyChart('dashScoreChart');
  const ctx1 = document.getElementById('dashScoreChart').getContext('2d');
  const labels = state.audits.map(a => a.form.companyName.split(' ')[0]);
  state.charts['dashScoreChart'] = new Chart(ctx1, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: 'Audit Score',
        data: state.audits.map(a => a.kpis.auditScore),
        backgroundColor: state.audits.map(a => getScoreColorHex(a.kpis.auditScore) + 'cc'),
        borderColor: state.audits.map(a => getScoreColorHex(a.kpis.auditScore)),
        borderWidth: 1.5,
        borderRadius: 6,
      }]
    },
    options: chartOptions({ yMax: 100, title: '' })
  });

  // Risk pie
  const riskCounts = { Low: 0, Medium: 0, High: 0, Critical: 0 };
  state.audits.forEach(a => riskCounts[a.kpis.riskLabel]++);
  destroyChart('dashRiskChart');
  const ctx2 = document.getElementById('dashRiskChart').getContext('2d');
  state.charts['dashRiskChart'] = new Chart(ctx2, {
    type: 'doughnut',
    data: {
      labels: Object.keys(riskCounts),
      datasets: [{ data: Object.values(riskCounts), backgroundColor: [COLORS.green, COLORS.yellow, COLORS.red, '#dc2626'], borderWidth: 0, hoverOffset: 6 }]
    },
    options: doughnutOptions()
  });

  // Recent table
  const tbody = document.getElementById('dashRecentBody');
  tbody.innerHTML = '';
  [...state.audits].reverse().slice(0, 8).forEach(audit => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${audit.form.companyName}</strong></td>
      <td><span class="tag tag-industry">${audit.form.industry}</span></td>
      <td><span class="tag tag-type">${audit.form.auditType}</span></td>
      <td><strong style="color:${getScoreColorHex(audit.kpis.auditScore)}">${audit.kpis.auditScore}</strong></td>
      <td><span class="risk-badge risk-${audit.kpis.riskLabel.toLowerCase()}">${audit.kpis.riskLabel}</span></td>
      <td>${audit.form.auditorName}</td>
      <td><button class="btn-ghost" style="padding:5px 12px;font-size:12px" onclick="openAudit('${audit.id}')">View</button></td>
    `;
    tbody.appendChild(tr);
  });
}

// =============================================
// COMPANIES PAGE
// =============================================
function renderCompanies() {
  const grid = document.getElementById('companiesGrid');
  const empty = document.getElementById('companiesEmpty');
  grid.innerHTML = '';

  if (state.audits.length === 0) {
    empty.classList.remove('hidden');
    grid.innerHTML = '';
    return;
  }

  empty.classList.add('hidden');

  // Populate filters
  const industries = [...new Set(state.audits.map(a => a.form.industry))];
  const types = [...new Set(state.audits.map(a => a.form.auditType))];
  const industrySelect = document.getElementById('filterIndustry');
  const typeSelect = document.getElementById('filterAuditType');
  industrySelect.innerHTML = '<option value="">All Industries</option>' + industries.map(i => `<option value="${i}">${i}</option>`).join('');
  typeSelect.innerHTML = '<option value="">All Audit Types</option>' + types.map(t => `<option value="${t}">${t}</option>`).join('');

  filterCompanies();
}

function filterCompanies() {
  const search = document.getElementById('companySearch').value.toLowerCase();
  const industry = document.getElementById('filterIndustry').value;
  const risk = document.getElementById('filterRisk').value;
  const type = document.getElementById('filterAuditType').value;

  const filtered = state.audits.filter(a => {
    const nameMatch = a.form.companyName.toLowerCase().includes(search) || a.form.location.toLowerCase().includes(search);
    const indMatch = !industry || a.form.industry === industry;
    const riskMatch = !risk || a.kpis.riskLabel === risk;
    const typeMatch = !type || a.form.auditType === type;
    return nameMatch && indMatch && riskMatch && typeMatch;
  });

  const grid = document.getElementById('companiesGrid');
  const empty = document.getElementById('companiesEmpty');
  grid.innerHTML = '';

  if (filtered.length === 0) {
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');

  filtered.forEach((audit, i) => {
    const card = document.createElement('div');
    card.className = 'company-card';
    card.style.animationDelay = (i * 60) + 'ms';
    const colorIdx = Math.abs(hashCode(audit.form.companyName)) % AVATAR_COLORS.length;
    const initials = audit.form.companyName.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
    card.innerHTML = `
      <div class="company-card-header">
        <div style="display:flex;align-items:flex-start;gap:12px;flex:1">
          <div class="company-avatar" style="background:${AVATAR_COLORS[colorIdx]}">${initials}</div>
          <div style="flex:1">
            <div class="company-name">${audit.form.companyName}</div>
            <div class="company-meta">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg>
              ${audit.form.location}
            </div>
          </div>
        </div>
        <span class="risk-badge risk-${audit.kpis.riskLabel.toLowerCase()}">${audit.kpis.riskLabel}</span>
      </div>
      <div class="company-tags">
        <span class="tag tag-industry">${audit.form.industry}</span>
        <span class="tag tag-type">${audit.form.auditType}</span>
      </div>
      <div class="company-scores">
        <div class="score-item">
          <div class="score-label">Audit</div>
          <div class="score-value" style="color:${getScoreColorHex(audit.kpis.auditScore)}">${audit.kpis.auditScore}</div>
        </div>
        <div class="score-item">
          <div class="score-label">Perf</div>
          <div class="score-value" style="color:${getScoreColorHex(audit.kpis.performance)}">${audit.kpis.performance}</div>
        </div>
        <div class="score-item">
          <div class="score-label">Comp</div>
          <div class="score-value" style="color:${getScoreColorHex(audit.kpis.compliance)}">${audit.kpis.compliance}</div>
        </div>
        <div class="score-item">
          <div class="score-label">Sec</div>
          <div class="score-value" style="color:${getScoreColorHex(audit.kpis.security)}">${audit.kpis.security}</div>
        </div>
      </div>
      <div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center">
        <span style="font-size:12px;color:var(--text-3)">${audit.form.auditorName} · ${formatDate(audit.form.auditDate)}</span>
      </div>
    `;
    card.addEventListener('click', () => openAudit(audit.id));
    grid.appendChild(card);
  });
}

function openAudit(id) {
  state.currentAuditId = id;
  navigate('currentAudit');
}

// =============================================
// CURRENT AUDIT PAGE
// =============================================
function renderCurrentAudit(id, redraw = false) {
  const audit = state.audits.find(a => a.id === id);
  if (!audit) {
    document.getElementById('currentAuditEmpty').style.display = '';
    document.getElementById('currentAuditContent').classList.add('hidden');
    return;
  }

  document.getElementById('currentAuditEmpty').style.display = 'none';
  document.getElementById('currentAuditContent').classList.remove('hidden');

  // Header
  const colorIdx = Math.abs(hashCode(audit.form.companyName)) % AVATAR_COLORS.length;
  const initials = audit.form.companyName.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
  document.getElementById('companyHeader').innerHTML = `
    <div class="company-header-left">
      <div class="ch-avatar" style="background:${AVATAR_COLORS[colorIdx]}">${initials}</div>
      <div>
        <div class="ch-name">${audit.form.companyName}</div>
        <div class="ch-meta">
          <span class="ch-meta-item"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg>${audit.form.location}</span>
          <span class="ch-meta-item"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 00-2-2h-4a2 2 0 00-2 2v16"/></svg>${audit.form.industry}</span>
          <span class="ch-meta-item"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v4l3 3"/></svg>${formatDate(audit.form.auditDate)}</span>
          <span class="ch-meta-item">Auditor: ${audit.form.auditorName}</span>
        </div>
      </div>
    </div>
    <div class="company-header-right">
      <span class="risk-badge risk-${audit.kpis.riskLabel.toLowerCase()}">${audit.kpis.riskLabel} Risk</span>
      <button class="btn-primary-sm" onclick="openReportModal('${id}')">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
        View Report
      </button>
      <button class="btn-ghost" style="padding:7px 14px;font-size:12.5px" onclick="navigate('companies')">← Back</button>
    </div>
  `;

  switchTab('overview', true);
  renderOverviewTab(audit);
}

function switchTab(tab, force = false) {
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.tab-content').forEach(c => c.classList.add('hidden'));
  document.querySelector(`[data-tab="${tab}"]`).classList.add('active');
  document.getElementById('tab-' + tab).classList.remove('hidden');

  const audit = state.audits.find(a => a.id === state.currentAuditId);
  if (!audit) return;

  if (tab === 'overview') renderOverviewTab(audit);
  if (tab === 'performance') renderPerformanceTab(audit);
  if (tab === 'compliance') renderComplianceTab(audit);
  if (tab === 'security') renderSecurityTab(audit);
  if (tab === 'operations') renderOperationsTab(audit);
  if (tab === 'insights') renderInsightsTab(audit);
}

// =============================================
// OVERVIEW TAB
// =============================================
function renderOverviewTab(audit) {
  const kpiRow = document.getElementById('auditKpiRow');
  kpiRow.innerHTML = '';
  [
    { label: 'Audit Score', value: audit.kpis.auditScore, suffix: '', color: getScoreColor(audit.kpis.auditScore), sub: 'Overall rating' },
    { label: 'Performance', value: audit.kpis.performance, suffix: '%', color: getScoreColor(audit.kpis.performance), sub: 'Operational score' },
    { label: 'Compliance', value: audit.kpis.compliance, suffix: '%', color: getScoreColor(audit.kpis.compliance), sub: 'Standards adherence' },
    { label: 'Security', value: audit.kpis.security, suffix: '%', color: getScoreColor(audit.kpis.security), sub: 'Security posture' },
    { label: 'Risk Level', value: audit.kpis.riskLevel, suffix: '%', color: audit.kpis.riskLevel > 60 ? 'red' : audit.kpis.riskLevel > 35 ? 'yellow' : 'green', sub: audit.kpis.riskLabel + ' Risk' }
  ].forEach((kpi, i) => kpiRow.appendChild(makeKpiCard(kpi, i)));

  // Radar chart
  destroyChart('overviewRadar');
  const ctx = document.getElementById('overviewRadar').getContext('2d');
  state.charts['overviewRadar'] = new Chart(ctx, {
    type: 'radar',
    data: {
      labels: ['Performance', 'Compliance', 'Security', 'Operations', 'Risk Mgmt'],
      datasets: [{
        data: [
          audit.kpis.performance,
          audit.kpis.compliance,
          audit.kpis.security,
          audit.operations.metrics[0].value,
          100 - audit.kpis.riskLevel
        ],
        backgroundColor: COLORS.blueDim,
        borderColor: COLORS.blue,
        borderWidth: 2,
        pointBackgroundColor: COLORS.blue,
        pointRadius: 4
      }]
    },
    options: radarOptions()
  });

  // Gauges
  const gaugeGrid = document.getElementById('gaugeGrid');
  gaugeGrid.innerHTML = '';
  [
    { label: 'Audit Score', value: audit.kpis.auditScore, color: getScoreColorHex(audit.kpis.auditScore) },
    { label: 'Performance', value: audit.kpis.performance, color: getScoreColorHex(audit.kpis.performance) },
    { label: 'Compliance', value: audit.kpis.compliance, color: COLORS.green },
    { label: 'Security', value: audit.kpis.security, color: COLORS.blue }
  ].forEach(g => gaugeGrid.appendChild(makeGauge(g)));

  // Estimated fields
  const estimatedCard = document.getElementById('overviewEstimatedCard');
  if (audit.estimated.length > 0) {
    estimatedCard.innerHTML = `
      <div class="card-header"><span class="card-title">Estimated Fields</span></div>
      <div class="estimated-section">
        <div class="estimated-title">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="${COLORS.yellow}" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
          The following fields were not found in uploaded data and have been estimated:
        </div>
        <div class="estimated-tags">${audit.estimated.map(e => `<span class="estimated-tag">${e}</span>`).join('')}</div>
      </div>
    `;
    estimatedCard.classList.remove('hidden');
  } else {
    estimatedCard.classList.add('hidden');
  }
}

// =============================================
// PERFORMANCE TAB
// =============================================
function renderPerformanceTab(audit) {
  const p = audit.performance;
  const kpiRow = document.getElementById('perfKpiRow');
  kpiRow.innerHTML = '';
  [
    { label: 'Efficiency', value: p.efficiency, suffix: '%', color: getScoreColor(p.efficiency), sub: 'Output/Target ratio' },
    { label: 'Productivity', value: p.productivity, suffix: 'x', color: p.productivity >= 1 ? 'green' : 'yellow', sub: 'Productivity index' },
    { label: 'Utilization', value: p.utilization, suffix: '%', color: getScoreColor(p.utilization), sub: 'Resource usage' },
    { label: 'Downtime', value: p.downtime, suffix: '%', color: p.downtime > 20 ? 'red' : p.downtime > 10 ? 'yellow' : 'green', sub: 'Downtime impact' },
    { label: 'Output', value: p.outputAchievement, suffix: '%', color: getScoreColor(p.outputAchievement), sub: 'Achievement rate' }
  ].forEach((kpi, i) => kpiRow.appendChild(makeKpiCard(kpi, i)));

  // Status badge
  document.getElementById('perfTrendBadge').textContent = p.status.label;
  document.getElementById('perfTrendBadge').style.background = getColorDim(p.status.color);
  document.getElementById('perfTrendBadge').style.color = getColorHex(p.status.color);

  // Line chart
  destroyChart('perfLineChart');
  const ctx1 = document.getElementById('perfLineChart').getContext('2d');
  state.charts['perfLineChart'] = new Chart(ctx1, {
    type: 'line',
    data: {
      labels: p.timeSeries.months,
      datasets: [
        { label: 'Efficiency %', data: p.timeSeries.efficiency, borderColor: COLORS.blue, backgroundColor: COLORS.blueDim, fill: true, tension: 0.4, borderWidth: 2, pointRadius: 3 },
        { label: 'Downtime %', data: p.timeSeries.downtime, borderColor: COLORS.red, backgroundColor: COLORS.redDim, fill: true, tension: 0.4, borderWidth: 2, pointRadius: 3 },
        { label: 'Output %', data: p.timeSeries.output, borderColor: COLORS.green, backgroundColor: COLORS.greenDim, fill: false, tension: 0.4, borderWidth: 2, pointRadius: 3, borderDash: [4,2] }
      ]
    },
    options: lineOptions()
  });

  // Stacked bar - planned vs actual
  destroyChart('perfBarChart');
  const ctx2 = document.getElementById('perfBarChart').getContext('2d');
  state.charts['perfBarChart'] = new Chart(ctx2, {
    type: 'bar',
    data: {
      labels: p.timeSeries.months,
      datasets: [
        { label: 'Planned', data: p.planned, backgroundColor: COLORS.blueDim, borderColor: COLORS.blue, borderWidth: 1, borderRadius: 3 },
        { label: 'Actual', data: p.actual, backgroundColor: COLORS.greenDim, borderColor: COLORS.green, borderWidth: 1, borderRadius: 3 }
      ]
    },
    options: chartOptions({ title: '' })
  });

  // Radar
  destroyChart('perfRadarChart');
  const ctx3 = document.getElementById('perfRadarChart').getContext('2d');
  state.charts['perfRadarChart'] = new Chart(ctx3, {
    type: 'radar',
    data: {
      labels: ['Efficiency', 'Quality', 'Speed', 'Reliability', 'Utilization'],
      datasets: [{
        data: [p.efficiency, p.quality, p.speed, p.reliability, p.utilization],
        backgroundColor: COLORS.greenDim,
        borderColor: COLORS.green,
        borderWidth: 2,
        pointBackgroundColor: COLORS.green,
        pointRadius: 4
      }]
    },
    options: radarOptions()
  });

  // Breakdown
  const breakdownEl = document.getElementById('perfBreakdown');
  breakdownEl.innerHTML = '';
  [
    { title: 'By Department', items: p.breakdown.departments },
    { title: 'By Quarter', items: p.breakdown.time },
    { title: 'By Resource', items: p.breakdown.resources }
  ].forEach(section => {
    const card = document.createElement('div');
    card.className = 'breakdown-card';
    card.innerHTML = `<div class="breakdown-title">${section.title}</div>` +
      section.items.map(item => `
        <div class="breakdown-item">
          <span class="breakdown-item-label">${item.name}</span>
          <div class="breakdown-bar-wrap">
            <div class="breakdown-bar" style="width:${item.value}%;background:${getScoreColorHex(item.value)}"></div>
          </div>
          <span class="breakdown-item-value">${item.value}%</span>
        </div>
      `).join('');
    breakdownEl.appendChild(card);
  });
}

// =============================================
// COMPLIANCE TAB
// =============================================
function renderComplianceTab(audit) {
  const c = audit.compliance;

  destroyChart('compliancePieChart');
  const ctx1 = document.getElementById('compliancePieChart').getContext('2d');
  state.charts['compliancePieChart'] = new Chart(ctx1, {
    type: 'pie',
    data: {
      labels: ['Compliant', 'Partial', 'Non-Compliant', 'N/A'],
      datasets: [{ data: [c.statuses.compliant, c.statuses.partial, c.statuses.nonCompliant, c.statuses.notApplicable], backgroundColor: [COLORS.green, COLORS.yellow, COLORS.red, '#64748b'], borderWidth: 0, hoverOffset: 6 }]
    },
    options: doughnutOptions()
  });

  destroyChart('complianceDonutChart');
  const ctx2 = document.getElementById('complianceDonutChart').getContext('2d');
  state.charts['complianceDonutChart'] = new Chart(ctx2, {
    type: 'doughnut',
    data: {
      labels: c.standards.map(s => s.name),
      datasets: [{ data: c.standards.map(s => s.score), backgroundColor: [COLORS.blue, COLORS.green, COLORS.yellow, COLORS.purple, COLORS.orange], borderWidth: 0, hoverOffset: 6 }]
    },
    options: doughnutOptions()
  });

  destroyChart('complianceBarChart');
  const ctx3 = document.getElementById('complianceBarChart').getContext('2d');
  state.charts['complianceBarChart'] = new Chart(ctx3, {
    type: 'bar',
    data: {
      labels: ['Q1', 'Q2', 'Q3', 'Q4'],
      datasets: [{
        label: 'Audits Conducted',
        data: [
          Math.max(1, Math.round(c.auditFrequency * 0.8 + rand(-1, 1))),
          Math.max(1, Math.round(c.auditFrequency * 0.9 + rand(-1, 1))),
          Math.max(1, Math.round(c.auditFrequency)),
          Math.max(1, Math.round(c.auditFrequency * 1.1 + rand(-1, 1)))
        ],
        backgroundColor: COLORS.blueDim,
        borderColor: COLORS.blue,
        borderWidth: 1.5,
        borderRadius: 6
      }]
    },
    options: chartOptions({ title: '' })
  });

  // Gaps card
  const gapsCard = document.getElementById('complianceGapsCard');
  gapsCard.innerHTML = `
    <div class="card-header"><span class="card-title">Compliance Gaps & Status</span></div>
    <div class="gaps-grid">${c.gaps.map(g => {
      const statusColor = g.status === 'compliant' ? COLORS.green : g.status === 'partial' ? COLORS.yellow : COLORS.red;
      const statusBg = g.status === 'compliant' ? COLORS.greenDim : g.status === 'partial' ? COLORS.yellowDim : COLORS.redDim;
      return `
        <div class="gap-item">
          <div class="gap-icon" style="background:${statusBg}">
            <span style="font-size:18px">${g.icon}</span>
          </div>
          <div>
            <div class="gap-name">${g.name}</div>
            <div class="gap-status" style="color:${statusColor}">${g.status.toUpperCase()}</div>
          </div>
        </div>
      `;
    }).join('')}</div>
  `;
}

// =============================================
// SECURITY TAB
// =============================================
function renderSecurityTab(audit) {
  const s = audit.security;
  const r = audit.risk;

  destroyChart('secRiskPie');
  const ctx1 = document.getElementById('secRiskPie').getContext('2d');
  state.charts['secRiskPie'] = new Chart(ctx1, {
    type: 'doughnut',
    data: {
      labels: ['Critical', 'High', 'Medium', 'Low'],
      datasets: [{ data: [s.riskDistribution.critical, s.riskDistribution.high, s.riskDistribution.medium, s.riskDistribution.low], backgroundColor: ['#dc2626', COLORS.red, COLORS.yellow, COLORS.green], borderWidth: 0, hoverOffset: 6 }]
    },
    options: doughnutOptions()
  });

  destroyChart('secIncidentLine');
  const ctx2 = document.getElementById('secIncidentLine').getContext('2d');
  state.charts['secIncidentLine'] = new Chart(ctx2, {
    type: 'line',
    data: {
      labels: audit.performance.timeSeries.months,
      datasets: [{
        label: 'Security Incidents',
        data: s.incidentTrend,
        borderColor: COLORS.red,
        backgroundColor: COLORS.redDim,
        fill: true,
        tension: 0.4,
        borderWidth: 2,
        pointRadius: 3
      }]
    },
    options: lineOptions()
  });

  destroyChart('secControlsBar');
  const ctx3 = document.getElementById('secControlsBar').getContext('2d');
  state.charts['secControlsBar'] = new Chart(ctx3, {
    type: 'bar',
    data: {
      labels: s.controlsBreakdown.map(c => c.name),
      datasets: [{
        label: 'Control Score',
        data: s.controlsBreakdown.map(c => c.score),
        backgroundColor: s.controlsBreakdown.map(c => getScoreColorHex(c.score) + 'bb'),
        borderColor: s.controlsBreakdown.map(c => getScoreColorHex(c.score)),
        borderWidth: 1.5,
        borderRadius: 6
      }]
    },
    options: chartOptions({ yMax: 100, title: '' })
  });
}

// =============================================
// OPERATIONS TAB
// =============================================
function renderOperationsTab(audit) {
  const o = audit.operations;

  destroyChart('opsMetricsBar');
  const ctx1 = document.getElementById('opsMetricsBar').getContext('2d');
  state.charts['opsMetricsBar'] = new Chart(ctx1, {
    type: 'bar',
    data: {
      labels: o.metrics.map(m => m.name),
      datasets: [{
        label: 'Score',
        data: o.metrics.map(m => m.value),
        backgroundColor: o.metrics.map(m => getScoreColorHex(m.value) + 'cc'),
        borderColor: o.metrics.map(m => getScoreColorHex(m.value)),
        borderWidth: 1.5,
        borderRadius: 6
      }]
    },
    options: chartOptions({ yMax: 100, title: '' })
  });

  destroyChart('opsDowntimeLine');
  const ctx2 = document.getElementById('opsDowntimeLine').getContext('2d');
  state.charts['opsDowntimeLine'] = new Chart(ctx2, {
    type: 'line',
    data: {
      labels: audit.performance.timeSeries.months,
      datasets: [{
        label: 'Downtime %',
        data: o.downtime,
        borderColor: COLORS.orange,
        backgroundColor: 'rgba(249,115,22,0.1)',
        fill: true,
        tension: 0.4,
        borderWidth: 2,
        pointRadius: 3
      }]
    },
    options: lineOptions()
  });
}

// =============================================
// INSIGHTS TAB
// =============================================
function renderInsightsTab(audit) {
  const container = document.getElementById('insightsContent');
  const insights = audit.insights;

  const high = insights.filter(i => i.priority === 'high');
  const medium = insights.filter(i => i.priority === 'medium');
  const low = insights.filter(i => i.priority === 'low');

  let html = `
    <div class="section-header" style="margin-bottom:16px">
      <div><h2 style="font-family:var(--font-display);font-size:18px;font-weight:700;color:var(--text)">AI Insights & Recommendations</h2>
      <p style="font-size:13px;color:var(--text-3);margin-top:3px">Rule-based analysis across all audit dimensions</p></div>
    </div>
  `;

  const renderGroup = (items, title, icon) => {
    if (!items.length) return '';
    return `
      <div style="margin-bottom:24px">
        <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.8px;color:var(--text-3);margin-bottom:12px;display:flex;align-items:center;gap:8px">
          <span>${icon}</span> ${title}
        </div>
        <div class="insights-grid">${items.map((ins, i) => `
          <div class="insight-card ${ins.priority}" style="animation-delay:${i*80}ms">
            <div class="insight-header">
              <div class="insight-dot"></div>
              <span class="insight-priority">${ins.priority} Priority</span>
            </div>
            <div class="insight-title">${ins.title}</div>
            <div class="insight-desc">${ins.desc}</div>
            <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border)">
              <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-3);margin-bottom:4px">Recommendation</div>
              <div style="font-size:12.5px;color:var(--text-2)">${ins.recommendation}</div>
            </div>
          </div>
        `).join('')}</div>
      </div>
    `;
  };

  html += renderGroup(high, 'High Priority Issues', '🔴');
  html += renderGroup(medium, 'Medium Priority Issues', '🟡');
  html += renderGroup(low, 'Low Priority / Positive Findings', '🟢');

  container.innerHTML = html;
}

// =============================================
// REPORTS
// =============================================
function renderReports() {
  const empty = document.getElementById('reportsEmpty');
  const list = document.getElementById('reportsList');

  if (state.audits.length === 0) {
    empty.classList.remove('hidden');
    list.innerHTML = '';
    return;
  }

  empty.classList.add('hidden');
  list.innerHTML = '';

  state.audits.forEach((audit, i) => {
    const row = document.createElement('div');
    row.className = 'report-row';
    row.style.animationDelay = (i * 60) + 'ms';
    row.innerHTML = `
      <div class="report-info">
        <div class="report-icon">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/>
            <polyline points="14 2 14 8 20 8"/>
          </svg>
        </div>
        <div>
          <div class="report-name">${audit.form.companyName} — ${audit.form.auditType} Audit</div>
          <div class="report-meta-row">
            <span class="report-meta-item">📅 ${formatDate(audit.form.auditDate)}</span>
            <span class="report-meta-item">👤 ${audit.form.auditorName}</span>
            <span class="report-meta-item">🏭 ${audit.form.industry}</span>
            <span class="report-meta-item">Score: <strong style="color:${getScoreColorHex(audit.kpis.auditScore)}">${audit.kpis.auditScore}</strong></span>
            <span class="risk-badge risk-${audit.kpis.riskLabel.toLowerCase()}" style="margin-left:4px">${audit.kpis.riskLabel}</span>
          </div>
        </div>
      </div>
      <div class="report-actions">
        <button class="btn-ghost" onclick="openAudit('${audit.id}');navigate('currentAudit')" style="font-size:12px;padding:6px 14px">View Dashboard</button>
        <button class="btn-primary-sm" onclick="openReportModal('${audit.id}')">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
          Report
        </button>
      </div>
    `;
    list.appendChild(row);
  });
}

function openReportModal(id) {
  const audit = state.audits.find(a => a.id === id);
  if (!audit) return;

  document.getElementById('reportModalTitle').textContent = `${audit.form.companyName} — Audit Report`;
  document.getElementById('reportModal').classList.remove('hidden');

  const high = audit.insights.filter(i => i.priority === 'high');
  const medium = audit.insights.filter(i => i.priority === 'medium');
  const low = audit.insights.filter(i => i.priority === 'low');

  document.getElementById('reportModalBody').innerHTML = `
    <div class="report-doc" id="reportDocument">
      <h2>Executive Summary</h2>
      <div class="report-meta-grid">
        <div class="meta-item"><div class="meta-item-label">Company</div><div class="meta-item-value">${audit.form.companyName}</div></div>
        <div class="meta-item"><div class="meta-item-label">Location</div><div class="meta-item-value">${audit.form.location}</div></div>
        <div class="meta-item"><div class="meta-item-label">Industry</div><div class="meta-item-value">${audit.form.industry}</div></div>
        <div class="meta-item"><div class="meta-item-label">Audit Type</div><div class="meta-item-value">${audit.form.auditType}</div></div>
        <div class="meta-item"><div class="meta-item-label">Auditor</div><div class="meta-item-value">${audit.form.auditorName}</div></div>
        <div class="meta-item"><div class="meta-item-label">Role</div><div class="meta-item-value">${audit.form.auditorRole}</div></div>
        <div class="meta-item"><div class="meta-item-label">Date</div><div class="meta-item-value">${formatDate(audit.form.auditDate)}</div></div>
        <div class="meta-item"><div class="meta-item-label">Risk Level</div><div class="meta-item-value" style="color:${getRiskColor(audit.kpis.riskLabel)}">${audit.kpis.riskLabel}</div></div>
      </div>
      <p>This report presents the findings of the ${audit.form.auditType.toLowerCase()} audit conducted for ${audit.form.companyName}, headquartered in ${audit.form.location}. The audit was performed by ${audit.form.auditorName} (${audit.form.auditorRole}) and covers performance, compliance, security, and risk dimensions.</p>

      <h2>KPI Analysis</h2>
      <div class="report-kpi-grid">
        <div class="report-kpi-item"><div class="report-kpi-val" style="color:${getScoreColorHex(audit.kpis.auditScore)}">${audit.kpis.auditScore}</div><div class="report-kpi-lbl">Audit Score</div></div>
        <div class="report-kpi-item"><div class="report-kpi-val" style="color:${getScoreColorHex(audit.kpis.performance)}">${audit.kpis.performance}%</div><div class="report-kpi-lbl">Performance</div></div>
        <div class="report-kpi-item"><div class="report-kpi-val" style="color:${getScoreColorHex(audit.kpis.compliance)}">${audit.kpis.compliance}%</div><div class="report-kpi-lbl">Compliance</div></div>
        <div class="report-kpi-item"><div class="report-kpi-val" style="color:${getScoreColorHex(audit.kpis.security)}">${audit.kpis.security}%</div><div class="report-kpi-lbl">Security</div></div>
        <div class="report-kpi-item"><div class="report-kpi-val" style="color:${getRiskColor(audit.kpis.riskLabel)}">${audit.kpis.riskLevel}%</div><div class="report-kpi-lbl">Risk Level</div></div>
        <div class="report-kpi-item"><div class="report-kpi-val">${audit.performance.efficiency}%</div><div class="report-kpi-lbl">Efficiency</div></div>
      </div>

      <h2>Performance Analysis</h2>
      <p>The organization achieved an overall efficiency rate of ${audit.performance.efficiency}%, with a resource utilization of ${audit.performance.utilization}% and output achievement of ${audit.performance.outputAchievement}%. Downtime impact stood at ${audit.performance.downtime}%, ${audit.performance.downtime > 15 ? 'which is above acceptable thresholds and requires immediate attention' : 'within acceptable range'}.</p>
      <p>Performance status: <strong style="color:${getColorHex(audit.performance.status.color)}">${audit.performance.status.label}</strong>. Productivity index is ${audit.performance.productivity}x, ${audit.performance.productivity >= 1 ? 'meeting' : 'below'} the target of 1.0x.</p>

      <h2>Compliance Assessment</h2>
      <p>Compliance score of ${audit.compliance.score}% with ${audit.compliance.statuses.compliant}% of controls fully compliant, ${audit.compliance.statuses.partial}% partially compliant, and ${audit.compliance.statuses.nonCompliant}% non-compliant. Key standards coverage: ISO 27001 (${audit.compliance.iso}%), GDPR (${audit.compliance.gdpr}%), HIPAA (${audit.compliance.hipaa}%).</p>
      <h3>Identified Compliance Gaps</h3>
      <div class="report-rec-list">${audit.compliance.gaps.filter(g => g.status !== 'compliant').map(g => `<div class="report-rec-item ${g.status === 'gap' ? 'high' : 'medium'}">${g.icon} <strong>${g.name}:</strong> ${g.status === 'gap' ? 'Non-compliant — immediate action required' : 'Partially compliant — review and improve'}</div>`).join('')}</div>

      <h2>Security & Risk</h2>
      <p>Security score: ${audit.security.score}/100. ${audit.security.incidents} incidents recorded in the reporting period, with ${audit.security.vulnerabilities} open vulnerabilities. Security controls effectiveness: ${audit.security.controls}%. Overall risk level: <strong style="color:${getRiskColor(audit.kpis.riskLabel)}">${audit.kpis.riskLabel} (${audit.kpis.riskLevel}%)</strong>.</p>

      <h2>Recommendations</h2>
      <div class="report-rec-list">
        ${[...high, ...medium, ...low].map(ins => `
          <div class="report-rec-item ${ins.priority}">
            <div>
              <strong>${ins.title}</strong><br>
              <span style="font-size:12px">${ins.recommendation}</span>
            </div>
          </div>
        `).join('')}
      </div>

      <h2>Conclusion</h2>
      <p>This audit of ${audit.form.companyName} reveals a ${audit.kpis.riskLabel.toLowerCase()} risk profile with an overall audit score of ${audit.kpis.auditScore}/100. ${audit.kpis.auditScore >= 80 ? 'The organization demonstrates strong operational practices with minor areas for improvement.' : audit.kpis.auditScore >= 60 ? 'There are several areas requiring attention to meet industry standards.' : 'Significant improvements are needed across multiple operational dimensions.'}</p>
      <p style="font-size:12px;color:var(--text-3);margin-top:20px;padding-top:16px;border-top:1px solid var(--border)">Report generated by AuditIQ on ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}. This report is confidential and intended for authorized personnel only.</p>
    </div>
  `;
}

function closeReportModal() {
  document.getElementById('reportModal').classList.add('hidden');
}

function downloadPDF() {
  const { jsPDF } = window.jspdf;
  const audit = state.audits.find(a => a.id === state.currentAuditId) || state.audits[state.audits.length - 1];
  if (!audit) return;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const margin = 20;
  let y = margin;

  // Header
  doc.setFillColor(37, 99, 235);
  doc.rect(0, 0, 210, 40, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text('AuditIQ Enterprise Report', margin, 22);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'normal');
  doc.text(`${audit.form.companyName} — ${audit.form.auditType} Audit`, margin, 32);
  y = 52;

  doc.setTextColor(30, 30, 40);
  const addSection = (title, content) => {
    if (y > 260) { doc.addPage(); y = 20; }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(37, 99, 235);
    doc.text(title, margin, y); y += 7;
    doc.setFillColor(230, 238, 255);
    doc.rect(margin, y, 170, 0.5, 'F'); y += 6;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(60, 60, 80);
    const lines = doc.splitTextToSize(content, 170);
    doc.text(lines, margin, y);
    y += lines.length * 5 + 8;
  };

  addSection('Company & Audit Details',
    `Company: ${audit.form.companyName}\nLocation: ${audit.form.location}\nIndustry: ${audit.form.industry}\nAudit Type: ${audit.form.auditType}\nAuditor: ${audit.form.auditorName} (${audit.form.auditorRole})\nDate: ${formatDate(audit.form.auditDate)}`
  );

  addSection('KPI Summary',
    `Audit Score: ${audit.kpis.auditScore}/100\nPerformance: ${audit.kpis.performance}%\nCompliance: ${audit.kpis.compliance}%\nSecurity: ${audit.kpis.security}%\nRisk Level: ${audit.kpis.riskLabel} (${audit.kpis.riskLevel}%)`
  );

  addSection('Performance Analysis',
    `Efficiency: ${audit.performance.efficiency}% | Utilization: ${audit.performance.utilization}%\nOutput Achievement: ${audit.performance.outputAchievement}% | Downtime: ${audit.performance.downtime}%\nProductivity Index: ${audit.performance.productivity}x\nStatus: ${audit.performance.status.label}`
  );

  addSection('Compliance Assessment',
    `Overall Score: ${audit.compliance.score}%\nISO 27001: ${audit.compliance.iso}% | GDPR: ${audit.compliance.gdpr}% | HIPAA: ${audit.compliance.hipaa}%\nCompliant Controls: ${audit.compliance.statuses.compliant}% | Non-Compliant: ${audit.compliance.statuses.nonCompliant}%`
  );

  addSection('Security & Risk',
    `Security Score: ${audit.security.score}/100\nIncidents: ${audit.security.incidents} | Vulnerabilities: ${audit.security.vulnerabilities}\nControls Score: ${audit.security.controls}% | Patch Compliance: ${audit.security.patchCompliance}%`
  );

  const recs = audit.insights.map(i => `[${i.priority.toUpperCase()}] ${i.title}: ${i.recommendation}`).join('\n');
  addSection('Recommendations', recs);

  doc.setFontSize(8);
  doc.setTextColor(150);
  doc.text(`Generated by AuditIQ on ${new Date().toLocaleDateString()} | Confidential`, margin, 285);

  doc.save(`AuditIQ_${audit.form.companyName.replace(/\s+/g, '_')}_Report.pdf`);
  showToast('PDF report downloaded!', 'success');
}

// =============================================
// HELPERS — CHART CONFIG
// =============================================
function chartOptions({ yMax, title = '' } = {}) {
  const isDark = state.theme === 'dark';
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: true, position: 'top', labels: { boxWidth: 12, padding: 12, font: { size: 11 } } },
      tooltip: { mode: 'index', intersect: false, backgroundColor: isDark ? '#1a1f2e' : '#fff', titleColor: isDark ? '#f1f5f9' : '#0f172a', bodyColor: isDark ? '#94a3b8' : '#475569', borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)', borderWidth: 1, padding: 10 }
    },
    scales: {
      x: { grid: { color: isDark ? COLORS.grid : COLORS.gridLight }, ticks: { font: { size: 11 } } },
      y: { grid: { color: isDark ? COLORS.grid : COLORS.gridLight }, ticks: { font: { size: 11 } }, max: yMax }
    }
  };
}

function lineOptions() { return chartOptions(); }

function doughnutOptions() {
  const isDark = state.theme === 'dark';
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: true, position: 'bottom', labels: { boxWidth: 12, padding: 10, font: { size: 11 } } },
      tooltip: { backgroundColor: isDark ? '#1a1f2e' : '#fff', titleColor: isDark ? '#f1f5f9' : '#0f172a', bodyColor: isDark ? '#94a3b8' : '#475569', borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)', borderWidth: 1, padding: 10 }
    },
    cutout: '60%'
  };
}

function radarOptions() {
  const isDark = state.theme === 'dark';
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: { backgroundColor: isDark ? '#1a1f2e' : '#fff', titleColor: isDark ? '#f1f5f9' : '#0f172a', bodyColor: isDark ? '#94a3b8' : '#475569', borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)', borderWidth: 1 }
    },
    scales: {
      r: {
        min: 0, max: 100,
        grid: { color: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)' },
        angleLines: { color: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)' },
        pointLabels: { font: { size: 11 }, color: isDark ? '#94a3b8' : '#475569' },
        ticks: { display: false }
      }
    }
  };
}

// =============================================
// UI HELPERS
// =============================================
function makeKpiCard({ label, value, suffix = '', color, sub }, delay = 0) {
  const card = document.createElement('div');
  card.className = `kpi-card ${color}`;
  card.style.animationDelay = delay * 80 + 'ms';
  card.innerHTML = `
    <div class="kpi-label">${label}</div>
    <div class="kpi-value ${color}">${value}${suffix}</div>
    <div class="kpi-sub">${sub}</div>
  `;
  return card;
}

function makeGauge({ label, value, color }) {
  const el = document.createElement('div');
  el.className = 'gauge-item';
  const r = 30, c = 2 * Math.PI * r, offset = c - (value / 100) * c;
  el.innerHTML = `
    <div class="gauge-label">${label}</div>
    <div class="gauge-ring">
      <svg width="80" height="80" viewBox="0 0 80 80">
        <circle cx="40" cy="40" r="${r}" fill="none" stroke="rgba(255,255,255,0.07)" stroke-width="7"/>
        <circle cx="40" cy="40" r="${r}" fill="none" stroke="${color}" stroke-width="7"
          stroke-dasharray="${c}" stroke-dashoffset="${offset}" stroke-linecap="round"
          style="transition:stroke-dashoffset 1s cubic-bezier(0.4,0,0.2,1)"/>
      </svg>
      <div class="gauge-ring-value">${value}</div>
    </div>
  `;
  return el;
}

function destroyChart(id) {
  if (state.charts[id]) {
    state.charts[id].destroy();
    delete state.charts[id];
  }
}

function destroyAllCharts() {
  Object.keys(state.charts).forEach(k => {
    state.charts[k].destroy();
    delete state.charts[k];
  });
}

function updateTopbarStats() {
  const n = state.audits.length;
  document.getElementById('tpAudits').textContent = `${n} Audit${n !== 1 ? 's' : ''}`;
  if (n > 0) {
    const avgScore = Math.round(state.audits.reduce((a, b) => a + b.kpis.auditScore, 0) / n);
    document.getElementById('tpAvgScore').textContent = `${avgScore} Avg Score`;
  }
}

function updateBadge() {
  document.getElementById('companiesBadge').textContent = state.audits.length;
}

function getScoreColor(v) {
  if (v >= 80) return 'green';
  if (v >= 65) return 'blue';
  if (v >= 50) return 'yellow';
  return 'red';
}

function getScoreColorHex(v) {
  if (v >= 80) return COLORS.green;
  if (v >= 65) return COLORS.blueLight;
  if (v >= 50) return COLORS.yellow;
  return COLORS.red;
}

function getColorHex(name) {
  return { blue: COLORS.blueLight, green: COLORS.green, yellow: COLORS.yellow, red: COLORS.red, purple: COLORS.purple }[name] || COLORS.blueLight;
}

function getColorDim(name) {
  return { blue: COLORS.blueDim, green: COLORS.greenDim, yellow: COLORS.yellowDim, red: COLORS.redDim, purple: COLORS.purpleDim }[name] || COLORS.blueDim;
}

function getRiskColor(label) {
  return { Low: COLORS.green, Medium: COLORS.yellow, High: COLORS.red, Critical: '#dc2626' }[label] || COLORS.yellow;
}

function formatDate(d) {
  if (!d) return '—';
  try { return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); }
  catch { return d; }
}

function rand(min, max) { return min + Math.random() * (max - min); }
function avg(arr) { return arr.reduce((a, b) => a + b, 0) / arr.length; }
function hashCode(str) { let h = 0; for (let i = 0; i < str.length; i++) h = (Math.imul(31, h) + str.charCodeAt(i)) | 0; return h; }

// =============================================
// INIT
// =============================================
document.addEventListener('DOMContentLoaded', () => {
  setChartDefaults();
  // Set today's date as default for audit date
  const today = new Date().toISOString().split('T')[0];
  document.getElementById('auditDate').value = today;
  navigate('dashboard');
  updateBadge();
});
