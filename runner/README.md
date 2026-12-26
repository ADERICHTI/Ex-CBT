# HyperCBT code runner

Runs candidates' code for code questions: a private Cloud Run service (`hypercbt-runner`, europe-west1) that only HyperCBT's functions can call.

- `server.js` the HTTP server, `run.js` programs, `web.js` + `webChecks.js` HTML & CSS in Chromium, `webDoc.js` the page (also the app's live preview).
- It never gets the expected outputs of programs; `functions/code.js` compares them.
- Code runs as a powerless user, one job at a time, with time, memory, process and output limits. Leftover processes and files are removed after each job.
- Programs run with no network at all, and the service account has no roles. The server refuses to start if that isolation doesn't hold.

## On this computer

`npm run runner` (there is no isolation outside the container, so it only listens on 127.0.0.1). Put `CODE_RUNNER_URL=http://127.0.0.1:8099` in `functions/.env.local`. For HTML & CSS set `CHROME_BIN` to Chrome's path. Tests: `npm run test:runner`.

## Going live (first time)

Run from this folder, in Bash. `FUNCTIONS_SA` is the account HyperCBT's functions run as (529237575394-compute@developer.gserviceaccount.com).

    gcloud iam service-accounts create hypercbt-runner --project quality-toolsx
    gcloud run deploy hypercbt-runner --source . --project quality-toolsx --region europe-west1 \
      --no-allow-unauthenticated --service-account hypercbt-runner@quality-toolsx.iam.gserviceaccount.com \
      --concurrency 1 --min-instances 0 --max-instances 10 --cpu 1 --memory 2Gi --timeout 120 --execution-environment gen2
    gcloud run services add-iam-policy-binding hypercbt-runner --project quality-toolsx --region europe-west1 \
      --member "serviceAccount:$FUNCTIONS_SA" --role roles/run.invoker

Then put the service's address in `functions/.env` as `CODE_RUNNER_URL`, and deploy the rules and the functions (`submitTest`, `deleteSubmission`, `releaseTestScores`, `markTestCode`, `remarkTestCode`, `runTestCode`) before the site. Later changes: the `gcloud run deploy` line again.
