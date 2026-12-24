<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.
https://ai.studio/apps/40aab1b1-eda9-47f6-88f9-f212fa5e2d67

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Tracking and measurement

Run the app on localhost or HTTPS with WebCodecs support for the clip's codec.
The analyzer decodes locally with Mediabunny. Use a fixed, level camera looking
along the implement axis. Keep the near end fully visible in real-time footage.
Enter the completed rep count for the selected window above the video.
Count each clean and press as one rep. The detector keeps up to that many
ascents in chronological order, prioritizing the largest net rises. It requires
at least 0.12 seconds, 8 cm and 55% of the largest qualifying rise. These are
heuristics for similar-range reps. Check the replay for partial or missed lifts.
Rejected ascents stay visible in the path but do not contribute to concentric
velocity or peak power when a count is set.

Confirm the analysis window. On a clear frame, tap the hub where
the sleeve meets the plate or log face. Avoid the projecting tip, which can shift
relative to the face as the bar rises. Fit the ring to the outer rim and enter
the measured diameter of that same face in millimeters.
A contrasting center dot can help on plain caps. Check the replay for false locks.

The overlay follows decoded frame timestamps. The tracker looks for a
distinctive plate color or a ring of bright markings on a dark face. When
neither provides a clear match, it uses template and rim tracking.
Signed vertical velocity and horizontal deviation use a locally fitted
trajectory. Phase means are time weighted. Path efficiency is absolute vertical
travel divided by two-dimensional path length. This is a geometric ratio.
Power and coaching cues are model estimates. Camera motion, perspective, depth
changes, motion blur and wrong reference sizes can invalidate the results.

If the cap changes appearance, the tracker also checks the most recent verified
template and the calibrated rim when its edges were visible at setup. If a lock
fails, the video seeks to the gap. Tap the actual center and choose Add Lock to
retry with both references. If the center cannot be identified, narrow the window.

Amber dashed segments indicate interpolation. Measurements are withheld if a
gap exceeds 120 ms, either endpoint is lost, or over 10% of frames are missing.
These are engineering thresholds. No accuracy claim for real lifts is implied.

Run Node tests with `node --import tsx --test src/utils/*.test.ts`. With Vite
running, open `/tests/video.html` in a browser with VP8 encoding and decoding.
It compresses simulated lifts, tracks from a mid-clip lock, exercises the overlay
and checks marker positions and timestamps against known frame coordinates.
