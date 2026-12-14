# Browser release pass · v0.3

## Purpose and scope

Make the existing Hollow Crown campaign directly playable through GitHub Pages and improve the first session and recovery paths around it. Preserve the original game bible, fine-voxel direction, seven-chapter campaign, version 2 save format, and active opening-production milestone. This is a browser release pass, not acceptance of final production art, combat balance, or target-device performance.

## Player-facing decisions

- Put How to play on the title and pause menus. Explain the Last Hearth, three ward-seals, keeper, descent gate, optional discoveries, and checkpoint recovery. Share one control reference with Settings and let players show field notes again.
- Offer Save files on title and pause. A download carries validated progression between browser origins. File selection previews a fully loadable checkpoint; a separate confirmation replaces the current run. Escape, Cancel, malformed data, unsupported versions, unreadable files, and oversized files leave the current descent intact.
- Preserve supported v1 migration. Validate portable files with an isolated GameEngine, including world/checkpoint constraints, before preview; revalidate when applying. A quota failure permits session-only play and download with an explicit warning.
- Treat a click destination as current input intent. Ordinary click movement continues after mouse release, but attacking, interruption, and pause clear the route. Pointer capture and button-state reconciliation prevent stuck attacks after outside releases or mouse chords.
- Graphics restoration preserves the current menu and paused simulation. Frame errors stop the loop and display a real reload action rather than leaving a loading screen forever.

Desktop keyboard and mouse with WebGL2 remain the supported input/runtime target. Touch and controller controls, cloud saves, account creation, telemetry, and new campaign content are outside this pass.

## Deployment contract

The routine quality workflow installs the committed dependencies and builds once. Strict types, all simulation tests, and the real project-path smoke (start, move, combat, pause, save, reload and Continue, without screenshots) run before a Pages artifact is created. The separate nightly/on-demand Full browser and visual review retains all 14 deep browser suites, including recovery, input, full campaign and native screenshot checks. Run the full review before major releases; its results do not block routine publishing. See [CI reliability](CI_RELIABILITY.md) for the two-lane policy.

Only a push or manual workflow dispatch on `main` can upload the Pages artifact and enter the deployment job. The deploy job depends on validation, uses the `github-pages` environment, and receives only `pages: write` and `id-token: write`. PR validation has read-only repository permissions. The published artifact is the same `dist/` that was checked, including bundled fonts and third-party notices. The Vite relative base remains `./`.

After deployment, a separate job with read-only repository permissions uses the actual Pages output URL for a live asset, input, save, reload, and Continue check. It preserves separate evidence and performs no rebuild or publication. The complete main workflow succeeds only after this live check succeeds.

GitHub Pages source must be **GitHub Actions**. This repository's source was enabled through its Settings page for this pass. No personal access token, custom domain, or external runtime CDN is introduced. The intended project URL is https://dovvnloading.github.io/Endless-Dungeon/ .

Official configuration references:

- https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages
- https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site

## Evidence gates

`npm run check` is the canonical types/simulation/build gate. `npm run test:e2e`, `npm run test:input`, `npm run test:release`, and `npm run test:pages` exercise real production builds. Pages verification serves a strict subdirectory without a development server's missing-path HTML fallback, checks scripts/styles/fonts/favicon/notices, and follows a real start/move/save/reload/Continue journey.

Save/recovery verification distinguishes ordinary UI actions, an imported legacy fixture, deliberately denied storage, and controlled WebGL failure. These tests do not change gameplay state through a production cheat API. Native screenshots are captured directly from the tested browser and inspected before publication. Software-rendered checks do not prove target-GPU performance or representative-player enjoyment.

The current validation report records completed checks and limitations. A missing browser executable or failed check remains a failure until an available environment runs it successfully.
