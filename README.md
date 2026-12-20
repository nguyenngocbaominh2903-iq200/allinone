# All-in-One

A responsive browser-based learning and games workspace.

## Deploy
This repository is a static website. Vercel can serve `index.html` directly; no local Node.js installation is required to view the deployed version.

## Current working features
- Responsive dashboard, dark/light theme, local profile and export.
- Typing practice with multiple language options, timer, WPM/CPM, accuracy, personal history.
- IELTS practice: auto-checked Reading and Listening exercises, browser speech synthesis, Speaking audio recording, Writing draft checklist.
- Rubik timer, solve history, PB, Ao5/Ao12, Vietnamese CFOP learning notes.
- Tic Tac Toe, Sudoku starter puzzle, Knowledge Quiz, chessboard study mode.
- Shogi 9x9 board layout for exploration.
- Local XP, streak calendar and achievements.

## Important limitations
- Progress currently lives in this browser's localStorage. There is no secure account system, cloud database, global leaderboard or cross-device sync yet.
- IELTS Speaking/Writing are not AI-scored. Listening uses browser speech synthesis rather than official test audio.
- Chess and Shogi are study boards, not complete legal-move engines or AI opponents. Sudoku currently provides a starter puzzle rather than a full generator.
- Rubik content is a learning guide and timer; the complete 57 OLL / 21 PLL visual algorithm catalogue is not yet included.
- No fabricated scores or secret client-side score bypasses are used. Real leaderboard results should come from verified server-side records.

## Next backend setup
A production account/database layer needs a Supabase project (Auth + Postgres + Row Level Security) and server-side API credentials for AI scoring. Do not put service-role keys or private API keys in browser code.
