/**
 * Register page — Netlify Forms.
 * Requires selected problem in localStorage (set from index.html "Select & Register").
 * Form submits natively to Netlify; after redirect to #thanks we show the success view.
 */
(function () {
  "use strict";

  const STORAGE_KEY = "invenza_selected_problem";
  // Stores registered team names on this device/browser (best-effort duplicate prevention).
  // Note: Netlify Forms alone cannot enforce global uniqueness across all users/devices.
  const REGISTERED_TEAMS_KEY = "invenza_registered_teams_v1";
  const PENDING_SUBMIT_KEY = "invenza_pending_team_submission_v1";
  const PENDING_TEAM_ID_KEY = "invenza_pending_team_id_v1";
  // Frontend lock: prevent the same browser from submitting twice
  const REGISTERED_LOCK_KEY = "registered";

  // Netlify Function endpoint (via netlify.toml redirect): /api/generateTeamID -> /.netlify/functions/generateTeamID
  const TEAM_ID_ENDPOINT = "/api/generateTeamID";

  /**
   * Reads the selected problem from localStorage (set when user clicks "Select & Register" on index).
   */
  function getSelectedProblem() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  /**
   * Redirects to domains page if no problem was selected (user opened register page directly).
   */
  function redirectToDomains() {
    window.location.replace("index.html#domains");
  }

  /**
   * Shows the success view (hides form and header). Used when Netlify redirects to register.html#thanks.
   */
  function showSuccessView() {
    var headerEl = document.getElementById("registerHeader");
    var formWrap = document.getElementById("registerFormWrap");
    var successEl = document.getElementById("registerSuccess");
    if (headerEl) headerEl.classList.add("hidden");
    if (formWrap) formWrap.classList.add("hidden");
    if (successEl) successEl.classList.remove("hidden");
  }

  function showError(message) {
    var errEl = document.getElementById("registerError");
    if (!errEl) return;
    errEl.textContent = message;
    errEl.classList.remove("hidden");
  }

  function hideError() {
    var errEl = document.getElementById("registerError");
    if (!errEl) return;
    errEl.textContent = "";
    errEl.classList.add("hidden");
  }

  function normalizeTeamName(name) {
    return String(name || "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
  }

  function loadRegisteredTeams() {
    try {
      var raw = localStorage.getItem(REGISTERED_TEAMS_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      return {};
    }
  }

  function saveRegisteredTeams(map) {
    try {
      localStorage.setItem(REGISTERED_TEAMS_KEY, JSON.stringify(map || {}));
    } catch (e) {}
  }

  /**
   * Calls the Netlify Function to get the next sequential Team ID.
   * Returns a string like "INV-001".
   */
  async function generateTeamID() {
    var emailEl = document.getElementById("email");
    var email = emailEl ? String(emailEl.value || "").trim() : "";

    var res = await fetch(TEAM_ID_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email }),
    });
    if (!res.ok) throw new Error("Could not generate Team ID. Please try again.");
    var json = await res.json();
    if (json && json.error) throw new Error(json.error);
    if (!json || !json.teamID) throw new Error("Invalid Team ID response. Please try again.");
    return json.teamID;
  }

  /**
   * Page init: enforce selected problem, auto-fill hidden fields from localStorage, show success if #thanks.
   */
  function init() {
    // After Netlify processes the form it redirects to register.html#thanks — show success message.
    if (window.location.hash === "#thanks") {
      showSuccessView();
      // Finalize the "one problem per team" lock for THIS browser/device.
      // We store the team name in sessionStorage right before submit, then commit it here after redirect.
      try {
        var pendingRaw = sessionStorage.getItem(PENDING_SUBMIT_KEY);
        if (pendingRaw) {
          var pending = JSON.parse(pendingRaw);
          if (pending && pending.teamKey) {
            var teams = loadRegisteredTeams();
            teams[pending.teamKey] = {
              team_name: pending.team_name || "",
              selected_problem: pending.selected_problem || "",
              submitted_at: pending.submitted_at || new Date().toISOString()
            };
            saveRegisteredTeams(teams);
          }
          sessionStorage.removeItem(PENDING_SUBMIT_KEY);
        }
      } catch (e) {}

      // Clear the selected problem from localStorage after a successful submission
      // so the user doesn't accidentally register again.
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch (e) {}

      // Frontend lock: mark this browser/device as registered
      try {
        localStorage.setItem(REGISTERED_LOCK_KEY, "true");
      } catch (e) {}

      // Show the Team ID on the success message (stored just before submitting the form)
      try {
        var teamID = sessionStorage.getItem(PENDING_TEAM_ID_KEY);
        if (teamID) {
          var successTextEl = document.querySelector(".register-success-text");
          if (successTextEl) {
            successTextEl.textContent =
              "Thank you for registering. We have received your details for the selected problem. Your Team ID: " +
              teamID;
          }
          sessionStorage.removeItem(PENDING_TEAM_ID_KEY);
        }
      } catch (e) {}

      return;
    }

    var selected = getSelectedProblem();

    if (!selected || !selected.domain || !selected.title) {
      redirectToDomains();
      return;
    }

    // Auto-fill selected problem and domain for the form (all inputs have proper name attributes for Netlify)
    var selectedText = selected.domain + " — " + selected.title;
    var displayEl = document.getElementById("registerProblemDisplay");
    var selectedInput = document.getElementById("selectedProblem");
    var domainInput = document.getElementById("domain");

    if (displayEl) displayEl.textContent = "Selected problem: " + selected.title;
    if (selectedInput) selectedInput.value = selectedText;
    if (domainInput) domainInput.value = selected.domain || "";

    // Prevent duplicate team name submissions (best-effort, same browser/device).
    // This does NOT replace server-side validation; Netlify Forms can't enforce global uniqueness by itself.
    var formEl = document.getElementById("registerForm");
    var teamNameEl = document.getElementById("teamName");
    var teamIDEl = document.getElementById("teamID");
    var submitBtn = document.getElementById("registerSubmit");

    if (formEl && teamNameEl) {
      formEl.addEventListener("submit", async function (e) {
        hideError();

        // Frontend lock: prevent the same user submitting twice from the same browser
        try {
          if (localStorage.getItem(REGISTERED_LOCK_KEY)) {
            e.preventDefault();
            showError("You have already registered.");
            return;
          }
        } catch (err) {}

        var teamKey = normalizeTeamName(teamNameEl.value);
        if (!teamKey) return; // let HTML required validation handle empty values

        var teams = loadRegisteredTeams();
        if (teams[teamKey]) {
          e.preventDefault();
          showError("This team name is already registered. One problem per team is allowed.");
          return;
        }

        // If Team ID is not generated yet, stop submission, generate it first, then submit.
        if (teamIDEl && !teamIDEl.value) {
          e.preventDefault(); // prevent page reload until ID is generated

          if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = "Generating Team ID…";
          }

          try {
            var teamID = await generateTeamID();

            // Insert returned teamID into hidden input so Netlify Forms stores it
            teamIDEl.value = teamID;

            // Save for success screen display after Netlify redirect
            try {
              sessionStorage.setItem(PENDING_TEAM_ID_KEY, teamID);
            } catch (err) {}

            // Store pending submission details so we can commit it after the Netlify redirect to #thanks.
            try {
              sessionStorage.setItem(
                PENDING_SUBMIT_KEY,
                JSON.stringify({
                  teamKey: teamKey,
                  team_name: teamNameEl.value,
                  selected_problem: selectedText,
                  team_id: teamID,
                  submitted_at: new Date().toISOString(),
                })
              );
            } catch (err) {}

            // Submit the form to Netlify after Team ID is generated
            formEl.submit();
          } catch (err) {
            var msg =
              err && err.message ? err.message : "Could not generate Team ID. Please try again.";
            showError(msg);
            if (submitBtn) {
              submitBtn.disabled = false;
              submitBtn.textContent = "Register";
            }
          }

          return;
        }

        // If Team ID already exists, let the normal submission proceed.
        // Still store pending submission details for the duplicate-prevention cache.
        try {
          sessionStorage.setItem(
            PENDING_SUBMIT_KEY,
            JSON.stringify({
              teamKey: teamKey,
              team_name: teamNameEl.value,
              selected_problem: selectedText,
              team_id: (teamIDEl && teamIDEl.value) || "",
              submitted_at: new Date().toISOString(),
            })
          );
        } catch (err) {}
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
