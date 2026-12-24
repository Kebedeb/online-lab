# Name: Pending

*Official Start Date: December 21, 2026 by Addona and Biruk*

## Idea

Build a website where people can experiment with and learn physics and electrical engineering systems: change a value, watch what happens, and see the math behind it.




| Area | What it contains | 
|---|---|
| `ee/` | Electrical engineering simulations | 
| `physics/` | Physics simulations | 
| `web/` | The website: pages, controls, graphs, animations | 



Each simulation has two halves:

- **The model** does the calculations. Knows nothing about buttons, colors, or web pages.
- **The view** is what people see on the website. Sends values to the model and draws what comes back.

This lets us work on each half separately. A model can be written and tested on your own computer without opening the website.

## Planned Directory (Obviously can be changed if you do not like it)


```text
lab_root/
├── README.md                  Short introduction and how to run the project
├── plan.md                    This file
├── LICENSE                    How others may use our code (to be chosen)
│
├── ee/                        Electrical engineering models
│   ├── simulation_1/
│   │   ├── README.md          The concept, equations, and assumptions
│   │   ├── sim.json           The simulation's inputs and outputs
│   │   ├── src/               The calculations
│   │   └── tests/             Checks against known answers
│   ├── simulation_2/          Same layout
│   ├── topic_1/               Optional topic folder; simulations inside it
│   │   └── simulation_3/      have the same layout
│   └── shared/                Code used by more than one EE simulation
│
├── physics/                   Physics models
│   ├── simulation_1/          Same layout as above
│   ├── simulation_2/
│   ├── topic_1/               Optional topic folder, e.g. quantum_mechanics/
│   │   └── simulation_3/      Same layout as above
│   └── shared/                Code used by more than one physics simulation
│
├── web/                       The website
│   └── src/
│       ├── common/            Sliders, graphs, play/pause, page layout
│       ├── runners/           Connects each language to the website
│       └── views/             Custom visuals for each simulation
│           ├── ee/
│           │   └── simulation_1/
│           └── physics/
│               ├── simulation_1/
│               └── topic_1/
│                   └── simulation_3/
│
├── docs/
│   └── decisions/             One short file for each big decision
│
└── .github/                   Automatic testing and publishing
```

## How the models interface with the website

Every model follows the same small agreement, whatever language it is written in (can possibly be written in any language):

1. **Start** with a set of input values.
2. **Step** forward in time, if the system changes over time.
3. **Return** the results as numbers.

A small file called `sim.json` describes the inputs and outputs. Here is an example below of what it could look like: 

```json
{
  "name": "Simulation 1",
  "language": "cpp",
  "inputs": [
    { "id": "voltage", "label": "Voltage", "unit": "V", "min": 0, "max": 10, "default": 5 }
  ],
  "outputs": [
    { "id": "current", "label": "Current", "unit": "A" }
  ]
}
```

The website could read this file and create basic sliders and graphs by itself. A new model would then appear on the site early, and we could design a custom view for it afterwards.


## Languages and tools


| Part | Starting suggestion | flexible? |
|---|---|---|
| EE models | C++ | Yes, figured you would want to use it since you are comfortable with it |
| Physics models | Python | Yes, can differ for each simulation |
| Website | TypeScript and React | Fixed once chosen; I can handle this; you don't have to worry about it if you do not want to |
| Connecting models to the site | A small runner for each language | Fixed once chosen; I can handle this. You don't have to worry about it if you do not want to|
| Testing and publishing | GitHub Actions and GitHub Pages (both free) | Fixed once chosen; I can handle this. You don't have to worry about it if you do not want to |


**Adding another language.** Each new language needs its own runner and has to work in a browser. Rust is a realistic option. MATLAB is not, though it is still useful for checking our answers. Starting with just C++ and Python would help us keep things manageable, but obviously feel free to change language choices.

Everything would run on the visitor's own computer, so we would have no server to pay for or maintain. This might change as we develop the project further. 

## Avoiding Merge Conflicts

The layout is meant to keep us out of the same files:

- **Each simulation has its own folder.** Everything about its model stays there.
- **There is no master list to edit.** The website finds simulations by looking for `sim.json` files, so adding one does not change a shared file.
- **Each piece of work gets its own branch,** such as `ee/simulation_1` or `physics/simulation_1`, and is merged in small pieces. One of us reviewing it is enough for merging, but we should never work on main and never push without a branch and review from Claude. 



## Final point for a simulation?

Possible checklist:

- [ ] The README explains concepts and formulas well.
- [ ] The results match known answers, confident check from an AI model will also work.
- [ ] All edge cases are handled, or the user is told they will not work.
- [ ] It runs smoothly on an ordinary laptop (my laptop is a good benchmark for this).
- [ ] Easy to use by a non tech literate person.



## Ideas and Simulations

- Whatever is appropriate under our scope. 


## Questions we must answer

- What should our project name be?
- Method of communication since I really don't want to ruin our chat with complex physics, EE and web-design.

## PS

- I had to write this document for formality because people might be checking out our github accounts. It is nice to have a structured plan even if they see we haven't finished it. 
- Please feel free to make changes in this document if you want to. This is supposed to be fun. 

