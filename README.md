# Equal-wait toilets

**How many cubicles, urinals and basins would it take for women and men to wait the same time?**

**[Open the calculator](https://rafidmorshedi.github.io/equal-wait-toilets/)**

![The calculator, showing a theatre interval example and a floor plan](docs/screenshot.png)

> [!WARNING]
> This is a side project for playing with the numbers. It is not design, code compliance or professional advice, and it comes with no warranty of any kind.

## Background

This project came out of a conversation I had with my wife. It is a bit of a side project to explore toilet queues and play with the numbers from a queueing theory point of view.

The question is familiar to anyone who has been to a theatre at interval: why is there a line for the women's and not for the men's, and what would it take to fix it? Giving each side the same floor area sounds fair, but it doesn't give people the same wait. Cubicles take more room than urinals, and women's visits take longer on average.

## Aims

- Treat equality as **equal waiting time**, not equal floor area or equal fixture counts.
- Work out the fixtures needed for a chosen level of service, given how many people arrive and how long they take.
- Find the fairest split when the floor area is fixed.
- Draw a simple scaled plan, so the numbers turn into a space.
- Check the maths against an independent simulation.
- Make it quick to try many different sites.

## Example

A 600-seat theatre with a 15-minute interval, using the default assumptions:

| Option | Women's cubicles | Men's urinals + cubicles | Average wait, women | Average wait, men |
|---|---|---|---|---|
| Equal-wait plan, 70 m² | 14 | 6 + 4 | 13 s | 11 s |
| Same area, half each | 10 | 10 + 7 | 1 min 39 s | 0 s |

The share of people who go at once is assumed, so treat this as an illustration.

## What the literature says

This is a short review, not a systematic one. For the two journal articles and the thesis I relied on the abstract or public summary page, not the full text.

- **Equal area gives unequal waits.** Van Hautegem and Rogiest simulated a 15-minute rush with 10 women's toilets and 12 men's in equal areas. Women waited 6 min 19 s on average and men 11 s. Rebalancing to 13 and 8 made the waits roughly equal. [1]
- **Visit times differ.** Gwynne and others observed 502 people at a North American airport. Average time inside, without queuing, was 166 s for women and 136 s for men. Earlier studies they cite put urinal use at about 32–47 s, women's cubicle use at 80–97 s and men's cubicle use at 221–289 s. [2]
- **The gap shows up across building types.** Rawls found averages of 153–181 s for women and 84–113 s for men, depending on the site. [3]
- **Sharing helps.** In simulations by Bovens and Marcoci, gender-neutral bathrooms always cut women's waits. Men's waits fell or rose slightly, depending on the conditions. [4]
- **Codes are shifting.** The Australian Building Codes Board said women use toilets about 1.3 times as often and for about 1.6 times as long. It proposed lifting the average men's to women's ratio in single-auditorium theatres and cinemas from 1:1.25 to 1:1.8. [5] The published 2025 National Construction Code (NCC) increased women's provision in those buildings. [6]

## How it works

- **Queues.** Women's cubicles, urinals, men's cubicles and basins are separate first-come, first-served queues with random arrivals (M/M/c).
- **Rushes.** A short peak is solved as a time-varying queue that starts empty, so it still works when people arrive faster than the fixtures can serve them.
- **Steady flow.** All-day use is solved with Erlang C and an Allen–Cunneen adjustment for how much visit times vary.
- **Solver.** It finds the fewest fixtures that meet the target wait, then adds to the slower side until average waits are close. With a fixed area, it searches the possible splits.
- **Simulation.** A discrete-event model uses the same inputs with lognormal visit times, and the page shows both sets of results side by side. For rushes, the solver also uses a simulation to add a fixture where the target is still missed.

## Limits

- **Peak demand is assumed.** The share of people who go at once, and the share of men who need a cubicle, drive the answer. I found no solid published figures for either, so use counts from a real site.
- **Code minimums are unconfirmed.** Some NCC 2025 theatre figures were read from the consultation draft, and other table values need checking too. Use the adopted text for real work.
- **Only partly matched to published work.** `tests/ghent.js` rebuilds the layouts in [1]. Men's waits match for the 10 and 12 layout. Women's waits range from about 5 min 25 s to 7 min 21 s depending on when the rush starts, which the article doesn't state. For the 13 and 8 layout, my version has men waiting about a minute longer, where the article describes the waits as roughly equal.
- **Plans are concepts.** They don't cover detailed accessibility, doors, ducts, baby change or Changing Places rooms.
- **People are simplified.** Groups, parents with children, people who give up, cleaning closures and time at the mirror are left out.
- **Two groups only.** The model compares women's and men's rooms, plus one all-gender option. Real needs are more varied than that.

## Run it yourself

`index.html` is self-contained apart from a web font, so you can open it in a browser. To change it, edit the files in `src/` and rebuild:

```sh
python3 build.py              # writes index.html
node tests/engine.test.js     # checks the solver against known values and the simulation
node tests/ghent.js           # rebuilds the published layouts
```

## References

1. Van Hautegem, K. and Rogiest, W. (2017). [No more queueing at the ladies' room](http://peopleqm.blogspot.com/2017/07/no-more-queueing-at-ladies-room.html). People Queue Magazine, Ghent University.
2. Gwynne, S.M.V., Hunt, A.L.E., Thomas, J.R., Thompson, A.J.L. and Séguin, L. (2019). [The toilet paper: Bathroom dwell time observations at an airport](https://www.sciencedirect.com/science/article/abs/pii/S2352710218301098). *Journal of Building Engineering*, 24, 100751.
3. Rawls, S.K. (1988). [Restroom usage in selected public buildings and facilities: a comparison of females and males](https://vtechworks.lib.vt.edu/items/0ab3b38f-6b97-48f9-b772-3926f8950f9e). Virginia Polytechnic Institute and State University.
4. Bovens, L. and Marcoci, A. (2020). [The gender-neutral bathroom: a new frame and some nudges](https://doi.org/10.1017/bpp.2020.23). *Behavioural Public Policy*.
5. Australian Building Codes Board (2024). [Adequate toilets for women](https://www.abcb.gov.au/pcd/pcd-2025-adequate-toilets-women). NCC 2025 public comment draft.
6. Australian Building Codes Board (2026). [NCC 2025: Sanitary facilities](https://ncc.abcb.gov.au/ncc-2025/ncc-2025-key-changes/ncc-2025-sanitary-facilities).

## License and warranty

Released under the [MIT License](LICENSE). The software is provided "as is", without warranty of any kind. If you use it for anything real, check everything independently and get advice from a qualified professional.
