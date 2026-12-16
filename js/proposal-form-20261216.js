/* Train Develop Empower: proposal request form (contact page only).
   Replaces the proposal handler in main.js for pages whose form id is "proposalRequestForm".
   - The form has no action and its submit button is disabled in the markup, so nothing can
     post natively without this script. The button is enabled only after the handler is bound.
   - Web3Forms is the only request the visitor's message waits for, with a 15 s timeout.
   - The CRM WebToLead request is sent once per reference, never awaited, and its outcome is
     never claimed (no-cors responses are opaque).
   - proposal_form_submit is pushed once per reference, only when Web3Forms confirms acceptance.
   - Live requests only from the production host. Other hosts run a dry run. */
(function () {
  'use strict';

  var form = document.getElementById('proposalRequestForm');
  if (!form || form.getAttribute('data-ready') === 'true') return;

  var WEB3FORMS_URL = 'https://api.web3forms.com/submit';
  var WEB3FORMS_KEY = 'bcee330f-6626-42e0-a695-cfc1df761558';
  var CRM_URL = 'https://crm.zoho.com/crm/WebToLeadForm';
  var CRM_FIELDS = [
    ['xnQsjsdp', 'fcb43f85aa3ddd0e7dae5f69e406face942acd394c05c0ec041238eccc129561'],
    ['xmIwtLD', 'a0bae79eee9736b9e9c72e2665665cdaffde988b9aacdf8cb69c3b9ada7bd85bbe8ef4d325687be7aab671f8ac2e65ef'],
    ['actionType', 'TGVhZHM='],
    ['returnURL', 'null'],
    ['LEADCF5', 'Request a Proposal'],
    ['Lead Source', 'Inquiry Form'],
    ['Lead Status', 'New']
  ];
  var TIMEOUT_MS = 15000;
  var FALLBACK_EMAIL = 'iht@traindevelopempower.com';
  var DEFAULT_BUTTON_TEXT = 'Submit Training Request';

  var host = window.location.hostname;
  var isLive = host === 'traindevelopempower.com' || host === 'www.traindevelopempower.com';

  var btn = form.querySelector('.form-submit');
  var success = document.getElementById('formSuccess');
  var errorBox = document.getElementById('formError');
  var fallbackNote = document.getElementById('proposalFormFallback');
  var categoryField = document.getElementById('category');
  var courseInterestField = document.getElementById('courseInterest');
  var courseOptions = document.getElementById('courseInterestOptions');
  var courseOtherField = document.getElementById('courseInterestOther');
  var gadField = document.getElementById('zc_gad');
  var successText = success ? success.textContent : '';

  var reference = '';          // reused for retries until a confirmed acceptance
  var crmSentFor = '';         // reference the CRM request was already sent for
  var eventSentFor = '';       // reference proposal_form_submit was already pushed for
  var inFlight = false;

  var courseCatalog = {
    'Leadership & Management': [
      'Leadership Excellence for Managers',
      'Coaching & Mentoring for Performance',
      'Communication & Influencing Skills',
      'Building High-Performing Teams',
      'Emotional Intelligence for Leaders'
    ],
    'Procurement & Contracts': [
      'Strategic Sourcing & Category Management',
      'Supplier Relationship Management',
      'Contract Management & Administration',
      'Procurement Best Practices & Commercial Excellence',
      'Negotiation Skills for Procurement Professionals'
    ],
    'Supply Chain & Logistics': [
      'Supply Chain Resilience & Risk Management',
      'Strategic Procurement & Vendor Management',
      'Inventory Optimization & Warehouse Management',
      'Logistics & Distribution Management Excellence',
      'Demand Planning & Supply Forecasting'
    ],
    'Operations & Productivity': [
      'Operational Excellence & Continuous Improvement',
      'Lean Principles for Business Performance',
      'Process Improvement & Performance Management',
      'Productivity Improvement Strategies',
      'Business Process Optimization'
    ],
    'Maintenance & Reliability': [
      'Maintenance Planning & Scheduling Excellence',
      'Reliability-Centered Maintenance (RCM)',
      'Root Cause Analysis & Failure Investigation',
      'Asset Management & Lifecycle Optimization',
      'Shutdown, Turnaround & Outage Management'
    ],
    'HSE & Compliance': [
      'Health, Safety & Environmental Management',
      'Risk Assessment & Hazard Identification',
      'Incident Investigation & Root Cause Analysis',
      'Compliance Management & Regulatory Requirements',
      'Building a Positive Safety Culture'
    ],
    'Security & Risk': [
      'Enterprise Risk Management',
      'Business Continuity & Crisis Management',
      'Security Risk Assessment & Mitigation',
      'Corporate Security Management',
      'Incident Investigation & Response'
    ],
    'Digital Transformation, AI & Emerging Technologies': [
      'Artificial Intelligence for Business Professionals',
      'Generative AI & Prompt Engineering for the Workplace',
      'Digital Transformation Strategy & Innovation',
      'Blockchain Technology & Business Applications',
      'Data Analytics & AI-Driven Decision Making'
    ]
  };

  function pushEvent(eventName, params) {
    window.dataLayer = window.dataLayer || [];
    var data = { event: eventName, page_path: window.location.pathname };
    for (var k in params) if (Object.prototype.hasOwnProperty.call(params, k)) data[k] = params[k];
    window.dataLayer.push(data);
  }

  function newReference() {
    var d = new Date();
    var ymd = d.getFullYear() + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2);
    var chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    var bytes = new Uint8Array(6);
    (window.crypto || window.msCrypto).getRandomValues(bytes);
    var tail = '';
    for (var i = 0; i < bytes.length; i++) tail += chars.charAt(bytes[i] % chars.length);
    return 'TDE-P-' + ymd + '-' + tail;
  }

  function decodeText(value) {
    var textarea = document.createElement('textarea');
    textarea.innerHTML = value || '';
    return textarea.value.trim();
  }

  function fieldValue(formData, name) {
    return decodeText((formData.get(name) || '').toString());
  }

  function hideMessages() {
    if (success) { success.style.display = 'none'; success.textContent = successText; }
    if (errorBox) { errorBox.textContent = ''; errorBox.style.display = 'none'; }
  }

  function showError(message) {
    if (success) success.style.display = 'none';
    if (errorBox) {
      errorBox.textContent = message;
      errorBox.style.display = 'block';
      errorBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  function showSuccess(ref) {
    if (errorBox) { errorBox.textContent = ''; errorBox.style.display = 'none'; }
    if (success) {
      success.textContent = successText + ' Your reference is ' + ref + '.';
      success.style.display = 'block';
      success.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  function getSelectedCourses() {
    if (!courseOptions) return [];
    return Array.prototype.slice.call(courseOptions.querySelectorAll('input[type="checkbox"]:checked'))
      .map(function (input) { return decodeText(input.value); })
      .filter(Boolean);
  }

  function syncCourseInterest() {
    if (!courseInterestField) return;
    var selectedCourses = getSelectedCourses();
    var otherCourse = courseOtherField ? decodeText(courseOtherField.value) : '';
    if (otherCourse) selectedCourses.push(otherCourse);
    courseInterestField.value = selectedCourses.join('; ');
    courseInterestField.setAttribute('value', courseInterestField.value);
  }

  function renderCourseOptions() {
    if (!courseOptions || !categoryField) return;
    var category = decodeText(categoryField.value);
    var courses = courseCatalog[category] || [];
    courseOptions.innerHTML = '';

    if (!courses.length) {
      var placeholder = document.createElement('p');
      placeholder.className = 'course-interest-placeholder';
      placeholder.textContent = category === 'Other / Custom Training'
        ? 'Use the custom programme field below.'
        : 'Select a category above to choose one or more courses.';
      courseOptions.appendChild(placeholder);
      syncCourseInterest();
      return;
    }

    courses.forEach(function (course, index) {
      var id = 'courseInterestOption' + index;
      var label = document.createElement('label');
      label.className = 'course-interest-choice';
      label.setAttribute('for', id);
      var checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.id = id;
      checkbox.value = course;
      checkbox.addEventListener('change', syncCourseInterest);
      var text = document.createElement('span');
      text.textContent = course;
      label.appendChild(checkbox);
      label.appendChild(text);
      courseOptions.appendChild(label);
    });
    syncCourseInterest();
  }

  // Same Web3Forms payload as the previous main.js handler, plus a Reference field and line.
  function buildWeb3FormsPayload(formData, ref) {
    var firstName = fieldValue(formData, 'firstName');
    var lastName = fieldValue(formData, 'lastName');
    var fullName = [firstName, lastName].filter(Boolean).join(' ');
    var organization = fieldValue(formData, 'organization');
    var email = fieldValue(formData, 'email');
    var phone = fieldValue(formData, 'phone');
    var mobile = fieldValue(formData, 'mobile');
    var jobTitle = fieldValue(formData, 'jobTitle');
    var category = fieldValue(formData, 'category');
    var courses = fieldValue(formData, 'courseInterest');
    var participants = fieldValue(formData, 'participants');
    var deliveryMethod = fieldValue(formData, 'deliveryMethod');
    var location = fieldValue(formData, 'trainingLocation');
    var timeframe = fieldValue(formData, 'trainingTimeframe');
    var sourcePage = window.location.href;
    var message = fieldValue(formData, 'message');
    var subjectLead = category && category !== '-None-' ? category : 'Training';
    var subjectTail = location || organization || 'Train Develop Empower';

    var details = [
      'New training proposal request from Train Develop Empower',
      'Reference: ' + ref,
      '',
      'Name: ' + (fullName || '(Not provided)'),
      'Organization: ' + (organization || '(Not provided)'),
      'Job title: ' + (jobTitle || '(Not provided)'),
      'Email: ' + (email || '(Not provided)'),
      'Phone: ' + (phone || '(Not provided)'),
      'Mobile / WhatsApp: ' + (mobile || '(Not provided)'),
      'Training category: ' + (category || '(Not selected)'),
      'Course / programme interest: ' + (courses || '(Not selected)'),
      'Estimated participants: ' + (participants || '(Not provided)'),
      'Preferred delivery method: ' + (deliveryMethod || '(Not selected)'),
      'Preferred training location: ' + (location || '(Not provided)'),
      'Preferred training date / timeframe: ' + (timeframe || '(Not provided)'),
      'Source page: ' + sourcePage,
      '',
      'Training requirements:',
      message || '(No message provided)'
    ].join('\n');

    var payload = new FormData();
    payload.append('access_key', WEB3FORMS_KEY);
    payload.append('subject', subjectLead + ' Proposal Request - ' + subjectTail);
    payload.append('from_name', 'Train Develop Empower Website');
    payload.append('name', fullName || organization || 'Website visitor');
    payload.append('email', email);
    payload.append('phone', phone || mobile);
    payload.append('message', details);
    payload.append('Reference', ref);
    payload.append('Organization', organization);
    payload.append('Job Title', jobTitle);
    payload.append('Training Category', category);
    payload.append('Course / Programme Interest', courses);
    payload.append('Estimated Participants', participants);
    payload.append('Preferred Delivery Method', deliveryMethod);
    payload.append('Preferred Training Location', location);
    payload.append('Preferred Training Date / Timeframe', timeframe);
    payload.append('Source Page', sourcePage);
    return payload;
  }

  // CRM WebToLead field names, in the same order the previous handler sent them (FormData of the old markup,
  // minus the Web3Forms fields). The visible controls now have neutral names; this table maps them.
  var CRM_VISIBLE = [
    ['aG9uZXlwb3Q', 'website'], ['First Name', 'firstName'], ['Last Name', 'lastName'], ['Company', 'organization'],
    ['Email', 'email'], ['Mobile', 'mobile'], ['Description', 'message'], ['Designation', 'jobTitle'], ['Phone', 'phone'],
    ['LEADCF6', 'category'], ['LEADCF4', 'courseInterest'], ['LEADCF52', 'participants'], ['LEADCF7', 'deliveryMethod'],
    ['LEADCF1', 'trainingLocation'], ['LEADCF2', 'trainingTimeframe']
  ];

  function buildCrmPayload(ref) {
    var visible = new FormData(form);
    var crm = new FormData();
    crm.append(CRM_FIELDS[0][0], CRM_FIELDS[0][1]);
    crm.append('zc_gad', gadField ? gadField.value : '');
    for (var i = 1; i < CRM_FIELDS.length; i++) {
      if (CRM_FIELDS[i][0] === 'LEADCF5') crm.append('LEADCF3', window.location.href);
      crm.append(CRM_FIELDS[i][0], CRM_FIELDS[i][1]);
    }
    CRM_VISIBLE.forEach(function (pair) {
      var value = visible.has(pair[1]) ? String(visible.get(pair[1])) : '';
      if (pair[0] === 'Description') value += '\n\nReference: ' + ref;
      crm.append(pair[0], value);
    });
    return crm;
  }

  function sendCrmOnce(ref) {
    if (crmSentFor === ref) return;
    crmSentFor = ref;
    try {
      fetch(CRM_URL, { method: 'POST', body: buildCrmPayload(ref), mode: 'no-cors', cache: 'no-cache' })
        .catch(function () { return null; });
    } catch (e) { /* never affects the visitor's message */ }
  }

  // Settles exactly once: 'accepted' (HTTP 200 with success:true, completed before the deadline), rejection
  // (error) or 'unconfirmed' (deadline reached). The deadline callback settles directly; there is no polling.
  // A response or JSON body that completes after the deadline can never produce 'accepted', even when abort is
  // unavailable or ignored: the settled flag is checked first, and the monotonic clock is checked again in case
  // the deadline callback itself was delayed. The single timer is cleared on every outcome.
  function sendWeb3Forms(payload) {
    return new Promise(function (resolve, reject) {
      var settled = false;
      var now = function () { return window.performance && performance.now ? performance.now() : Date.now(); };
      var deadline = now() + TIMEOUT_MS;
      var controller = window.AbortController ? new AbortController() : null;
      var timer = window.setTimeout(function () { settle('unconfirmed'); }, TIMEOUT_MS);

      function settle(outcome, err) {
        if (settled) return;
        settled = true;
        if (timer !== null) { window.clearTimeout(timer); timer = null; }
        if (outcome === 'accepted' && now() >= deadline) outcome = 'unconfirmed';
        if (outcome === 'unconfirmed' && controller) { try { controller.abort(); } catch (e) { /* ignore */ } }
        if (outcome === 'error') reject(err || new Error('rejected'));
        else resolve(outcome);
      }

      var request;
      try {
        request = fetch(WEB3FORMS_URL, {
          method: 'POST',
          body: payload,
          headers: { Accept: 'application/json' },
          signal: controller ? controller.signal : undefined
        });
      } catch (e) {
        settle('error', e);
        return;
      }
      request.then(function (response) {
        if (settled) return null;
        if (!response.ok) throw new Error('http');
        return response.json();
      }).then(function (data) {
        if (settled) return;
        if (!data || data.success !== true) throw new Error('rejected');
        settle('accepted');
      }).catch(function (err) {
        settle(now() >= deadline ? 'unconfirmed' : 'error', err);
      });
    });
  }

  function finish(delay) {
    window.setTimeout(function () {
      inFlight = false;
      btn.disabled = false;
      btn.textContent = DEFAULT_BUTTON_TEXT;
    }, delay);
  }

  renderCourseOptions();
  if (categoryField) categoryField.addEventListener('change', renderCourseOptions);
  if (courseOtherField) courseOtherField.addEventListener('input', syncCourseInterest);

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (inFlight) return;
    if (!form.reportValidity()) return;

    var honeypot = form.querySelector('[name="website"]');
    if (honeypot && honeypot.value) {
      showError('We could not send your request. Please try again or email us directly at ' + FALLBACK_EMAIL + '.');
      return;
    }

    syncCourseInterest();
    hideMessages();
    if (!reference) reference = newReference();
    var ref = reference;

    if (!isLive) {
      showError('Preview mode: this proposal request was checked but not sent. Live requests work only on traindevelopempower.com. Reference ' + ref + '.');
      return;
    }

    inFlight = true;
    btn.disabled = true;
    btn.textContent = 'Sending...';
    var payload = buildWeb3FormsPayload(new FormData(form), ref);
    sendCrmOnce(ref);

    sendWeb3Forms(payload).then(function (outcome) {
      if (outcome === 'accepted') {
        if (eventSentFor !== ref) {
          eventSentFor = ref;
          pushEvent('proposal_form_submit', { method: 'web3forms_accepted' });
        }
        reference = '';
        form.reset();
        renderCourseOptions();
        showSuccess(ref);
        btn.textContent = 'Message Sent!';
        finish(1800);
      } else {
        showError('We could not confirm that your request was received. Please do not resubmit straight away. ' +
          'Email us at ' + FALLBACK_EMAIL + ' quoting reference ' + ref + ', and we will check for it.');
        btn.textContent = DEFAULT_BUTTON_TEXT;
        finish(1800);
      }
    }, function () {
      showError('We could not send your request. Your details are still in the form. Please try again or email us at ' +
        FALLBACK_EMAIL + ' quoting reference ' + ref + '.');
      btn.textContent = DEFAULT_BUTTON_TEXT;
      finish(1800);
    });
  });

  form.setAttribute('data-ready', 'true');
  if (fallbackNote) fallbackNote.style.display = 'none';
  btn.disabled = false;
})();
