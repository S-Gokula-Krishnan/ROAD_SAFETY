# Message to paste into GPT Luna 6 (attach screenshots of the 7 design boards)

Rebuild the RoadGuard frontend to match these 7 screenshots. The files in design_source/ are the visual reference for exact colours, spacing, fonts and wording. They are a reference only, not code to paste into the app.

Screens: 1 Operations overview, 2 Incident management, 3 Hospital inbox, 4 Detection coverage, 5 Vehicle safety and sensors, 6 YOLOv8 detector, 7 Audit and logs.

Palette: bg #060a13, card #0d1526, border #1c2a44, text #f1f5f9, secondary #94a3b8, crash red #ef4444, Route A cyan #38bdf8, Route B emerald #10b981, system violet #a78bfa, warning amber #f59e0b. Fonts: Inter, Space Grotesk, JetBrains Mono.

Rules:
- Do not change the Command Map module or the live YOLO webcam panel. Only the UI around them changes.
- Keep the existing backend endpoints and React/Vite structure.
- Keep every "simulated" and "Unknown" label. Do not invent metrics. Keep the note "Prototype, simulated data, real emergency 112/108".
- No Google APIs. No API keys in code; keys only in a git-ignored .env.
- Build one screen at a time, starting with Overview. Run the app and send me a screenshot after each screen so I can compare it with the design.
- Text contrast at least 4.5:1, buttons at least 44 px tall, no information shown by colour alone.
