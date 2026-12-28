# Recording plan

Total time: about 1 minute 35 seconds. The words are in [SPEECH.md](SPEECH.md).

## Before recording

1. Start the project and wait until the page works:

   ```bash
   docker compose up --build
   ```

   Without Docker: `npm ci`, then `npm start`.
2. Open <http://localhost:8080>. Make the browser full screen (`F11`, on a Mac `Ctrl+Cmd+F`) on a 1920 × 1080 screen, zoom 100%.
3. Choose light or dark with the button at the top right. Both are readable.
4. Do one full practice run: ambulance, kill, start.
5. Restart the project, so the event list is clean. Then wait 60 seconds, so the busy roads have longer green times.
6. Optional: put a terminal with the logs on a second desktop, for one short cut. This shows only the interesting lines:

   ```bash
   docker compose logs -f --no-log-prefix coordinator intersection-b
   ```

7. Turn off notifications. Read the 10-line summary at the end of [CONCEPT.md](CONCEPT.md).

## The recording

| Time | Click or show | Speech line |
|---|---|---|
| 0:00 | Whole dashboard, cars moving. Move the mouse slowly over cards A, B, C, D | "Imagine four traffic lights in a city..." |
| 0:08 | Point at the coordinator box and the four moving green lines | "A normal web request is like sending a letter..." |
| 0:20 | Point at the table "gRPC traffic at the coordinator", the numbers go up | "The line stays open, and both sides can speak..." |
| 0:31 | Point at card A: the → road has a longer green time than the ↑ road | "In my project, four intersections talk to one coordinator..." |
| 0:36 | Click **Send ambulance** a little early. It needs up to 10 s to clear the road, then 10 s to drive | "So a busy road gets more green time. And when an ambulance comes..." |
| 0:52 | Wait until the event list says "Green corridor closed". Then click **Kill coordinator** | "Now the important part. I kill the coordinator..." |
| 0:55 | All four cards turn to **SAFE MODE**, both roads 8 s | "For three seconds, the signals wait. Then each one uses its own simple timer..." |
| 1:03 | Point at "Crossing roads open together: 0 times" | "Two crossing roads are never green together." |
| 1:07 | Click **Start coordinator**. The process number is new, the cards change back in a few seconds | "I start the coordinator again, and all four come back on their own." |
| 1:13 | Whole dashboard again, or the "At scale" part of CONCEPT.md | "With many servers, there is a trap..." |
| 1:27 | Whole dashboard | "What did I learn?..." |

For the 30-second version: start on the dashboard, click **Kill coordinator** after "Now I kill it", and **Start coordinator** after "never green together".

## If something goes wrong

| Problem | What to do |
|---|---|
| Page says "Waiting for the gateway…" | The gateway is not running. Look at `docker compose ps`, then run `docker compose up` again |
| Port 8080 is already used | Copy `.env.example` to `.env`, set `GATEWAY_PORT=8090`, start again, open port 8090 |
| "another ambulance is on the way" | Wait until the event list says "Green corridor closed" |
| The ambulance is still driving when you want to kill | Kill anyway. The corridor closes and the intersections go to safe mode. This is correct |
| The start button shows an error | You stopped the whole container. Run `docker compose start coordinator` |
| Card A shows the same green time for both roads | Wait 30 seconds more. The coordinator learns from 5-second windows |
| Your timing slips while you speak | Record the screen and the voice separately, and put them together later |
| Everything looks strange | `docker compose down`, then `docker compose up` |

This demo is a simulation. If somebody asks, say it: the traffic is simulated, but the processes, the gRPC calls and the crash are real.
