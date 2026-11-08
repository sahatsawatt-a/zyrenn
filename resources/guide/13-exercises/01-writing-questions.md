# Writing questions

**Where to find it:** Menu > **Exercises** > open one > the **Edit** tab at the top.

## Kinds of question

| Kind                               | The person…          | How it's marked                                                      |
| ---------------------------------- | -------------------- | -------------------------------------------------------------------- |
| **One choice**                     | picks one option     | Automatically                                                        |
| **Several choices**                | picks all that apply | Automatically                                                        |
| **True or false**                  | picks one            | Automatically                                                        |
| **Number**                         | types a number       | Automatically, within a **Tolerance** you set, with an optional unit |
| **Words**                          | types a short answer | Automatically, against the answers you allow                         |
| **Order**                          | puts things in order | Automatically                                                        |
| **Match**                          | pairs things up      | Automatically                                                        |
| **Written, checked by themselves** | writes freely        | By the person themselves, against your model answer                  |
| **Fill in the blanks**             | types in each gap    | Automatically, each gap as words or as a number                      |
| **Robot challenge**                | programs a robot     | On the server, by running their program in the physics               |

## Pictures and tables

Under a question's words, and under its **Why**, are **Picture** and **Table**.

- **Picture** opens the picture picker: upload one from your computer, pick one from the Drive, or paste a link. It goes in where the cursor is.
- **Table** puts in a table of 2, 3 or 4 columns, with a heading row and two rows to fill in. Write in its cells, and add a row by copying a line.
- Both go in as Markdown, and are drawn beneath the box as the person doing it will see them. A wide table scrolls sideways on a phone.

## Examples of each kind

| Kind                   | Example question                        | Answer                          |
| ---------------------- | --------------------------------------- | ------------------------------- |
| **One choice**         | Which part limits current?              | Resistor                        |
| **Several choices**    | Which of these are inputs?              | Button, sensor                  |
| **True or false**      | An LED works in either direction.       | False                           |
| **Number**             | What is 5 V across 220 Ω, in mA?        | 22.7, tolerance 0.1             |
| **Words**              | What does LED stand for?                | Light-emitting diode            |
| **Order**              | Put these in the order you'd wire them. | Power, resistor, LED, ground    |
| **Match**              | Match each part to its job.             | Resistor: limits current        |
| **Written**            | Explain why an LED needs a resistor.    | Compared with your model answer |
| **Fill in the blanks** | `V = [[I]] × [[R]]`                     | I and R                         |
| **Robot challenge**    | Park the car short of the wall.         | A program that stops it in time |

## Fill in the blanks

**Where to find it:** Menu > **Exercises** > open one > **Edit** > **Add a question** > **Fill in the blanks**.

Write the sentence in the question box, with each answer in double square brackets where the gap goes:

`Ohm's law says V = [[I]] × [[R]], so 2 A through 5 Ω gives [[10]] V.`

The person sees the sentence with a box in each gap. They can press Tab to go to the next box, and on a phone the boxes wrap with the words.

- **More than one right answer:** put a bar between them, as in `[[I | current]]`.
- **Words or a number:** under the question, each blank is listed. Choose **Words** or **Number** for each. Words ignore capitals, spaces and punctuation. A number can have a **Give or take**, as an amount or a percent. A blank whose answer is a number starts as **Number**. The word straight after a number's gap, such as V, can be typed after the number too.
- **Square brackets you want to show:** write `\[[` and it shows as `[[`. Inside a blank, write `\|` for a bar that isn't a second answer.
- **Where a blank can go:** among ordinary words. A blank can't go inside a formula, a link, a picture or code.
- **Values that change each try:** a blank's answer can be worked out, as in `[[{{= V / R}}]]`. Each try is marked against its own values. See [Values that change](/guide/exercises/values-that-change).
- **Marks:** every blank right earns all the points. With **Part marks** on, each blank right earns its share.

## Robot challenges

**Where to find it:** Menu > **Exercises** > open one > **Edit** > **Add a question** > **Robot challenge**.

Pick one of the robot challenges: **Once round the line**, **Stop short of the wall** or **Stack the red block**. Each comes with its robot, its world, its task and the blocks it allows. You can give it a title and a task of your own, a number of seconds, and for the wall, how near it must stop.

The person sees the task, the robot and the blocks. **Run** tries their program on the page as often as they like. **Hand in this program** sends it to the server, which runs it again in the same physics and judges it there. What the page shows never decides the mark.

- **Tries:** each program handed in is listed with what came of it, such as "Stopped 2.1 cm from the wall at 7.0 s." Up to 10 can be handed in in one try of the exercise, one at a time. The best one counts.
- **Marks:** a program that passes earns all the points. With **Part marks** on, the best one earns its points times how far it got: half way round the line, half the points.
- **Handed in early:** if the exercise is handed in while a program is still being run, its mark is added when the server is done.
- **Through a note's public link** nothing is kept, so a program can be tried there but not handed in. Share the exercise itself for that.
- **Values that change** can't be used: a challenge is the same every try.

## What goes in a question

- **The question itself**, with formatting, maths and pictures from the Drive.
- **The answer**, in the form its kind needs.
- **A hint**, shown only when asked for, before answering.
- **An explanation**, shown after answering. Say why the answer is right, and show the working.
- **Points**, if some questions count for more.

## See it as you write

Under each box, what you type is drawn as it will look, including maths like `$x^2$`. Check it there as you go. On the exercise page, a dollar amount such as $45 million stays as plain text.

## Shuffle

Questions and options can be shuffled, so two tries don't look the same. You can turn this on or off for each question, which is useful when options like "All of the above" have to stay last.

## Part marks

**Where to find it:** Menu > **Exercises** > open one > **Edit** > open a question > **More: points, part marks, a hint** > **Part marks**.

Without it, a question gives all its points or none. Turn it on to give some points for an answer that is partly right. It works on four kinds:

- **Several choices:** **Each right choice earns** some points, and **Each wrong choice takes off** some. Leave the first empty to share the question's points evenly. A question never goes below 0, and all the right choices with no wrong one always earn all its points. People see how much a wrong choice takes off before they choose.
- **Number:** add a band, such as **Within** 5% **earns** 50% of the points. An answer inside **Give or take** still earns all of them. You can add up to five bands, each wider than the one before and earning less. A number whose values change each try is measured against the value that try was given.
- **Match:** **Each pair right earns** some points, shared evenly if left empty.
- **Fill in the blanks:** **Each blank right earns** some points, shared evenly if left empty.

Points are kept to two decimal places. The score shows as, for example, **3.5 of 7**, and its percent is rounded down.

## Topics

A question's **More** has **Topic**: the lesson or skill it is about, such as "B1.4 Exponentials". When an exercise's questions have two or more topics, the result shows a score for each once the try is handed in, the weakest first. A topic under the pass mark shows in red. It shows what to go back to, which matters most for an exam drawn from many lessons. The exercise's **Results** page has a **By topic** section too: over everyone's best tries, how many of each topic's answers were right, weakest first. Its spreadsheet has a column for each topic too: each person's percent on it, empty where their best try asked none of it.

## Settings

Under **Settings** you can set a **Pass mark**, and write the intro people see before they start.

## Editing an exercise someone is doing

If you reword a question while someone has it open, their answer isn't marked against wording they never saw. Their page shows the new wording and asks again. Fixing only the answer takes effect without that step. Tries already handed in keep their scores until you regrade them, from **Results**.

## Good questions

- Test one thing at a time.
- Only ask about what has already been taught.
- Make wrong options believable, based on real mistakes.
- Write an explanation for every question, because that's where much of the learning happens.
