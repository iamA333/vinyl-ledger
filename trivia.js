// A short quiz about the song and album on screen. Needs no extra downloads.

const shuffle = list => list.map(item => [Math.random(), item]).sort((a, b) => a[0] - b[0]).map(pair => pair[1]);

// Four choices: the right one and up to three different wrong ones.
const choices = (right, wrong) => shuffle([right, ...shuffle([...new Set(wrong)].filter(w => w !== right)).slice(0, 3)]);

function buildQuestions(song, album) {
  const questions = [];
  const ask = (text, answer, wrong) => {
    const options = choices(answer, wrong);
    if (options.length > 1) questions.push({ text, answer, options });
  };

  const year = Number(song.released.match(/\b(19|20)\d{2}\b/)?.[0]);
  if (year) {
    const now = new Date().getFullYear();
    const nearby = [-7, -5, -3, -2, 2, 3, 5, 7].map(step => year + step).filter(y => y <= now);
    ask(`In which year was “${song.title}” released?`, String(year), nearby.map(String));
  }

  const names = album ? [...new Set(album.tracks.map(t => t.title))] : [];
  if (names.length >= 4) {
    const index = Math.floor(Math.random() * Math.min(names.length, 12));
    ask(`Which is track ${index + 1} on “${album.name}”?`, names[index], names);
    const count = album.tracks.length;
    ask(`How many tracks are on “${album.name}”?`, String(count),
      [-6, -4, -2, 2, 4, 6].map(step => count + step).filter(n => n > 0).map(String));
    const first = names[0];
    if (index !== 0) ask(`Which song opens “${album.name}”?`, first, names);
  }

  const genre = song.genre.split(", ")[0];
  if (genre) {
    const others = ["Pop", "Rock", "Hip hop", "R&B", "Soul", "Country", "Jazz", "Electronic", "Heavy metal", "Folk", "Reggae", "Blues"]
      .filter(other => !song.genre.toLowerCase().includes(other.toLowerCase()));
    ask(`Which genre is listed first for “${song.title}”?`, genre, others);
  }
  return shuffle(questions).slice(0, 4);
}

// Runs the quiz inside a pop-up, which also hides the answers shown on the page.
function startTrivia(dialog, song, album) {
  const part = name => dialog.querySelector(`[data-trivia="${name}"]`);
  const questions = buildQuestions(song, album);
  let current = 0, score = 0;

  // A VU-style meter whose needle swings up to the score, with one note per question.
  function showMeter() {
    const share = score / questions.length;
    part("meter").hidden = false;
    part("rank").textContent = share === 1 ? "Platinum record!" : share >= .75 ? "Gold record"
      : share >= .5 ? "Silver record" : "Keep spinning";
    part("points").textContent = `${score}/${questions.length}`;
    part("notes").replaceChildren(...questions.map((_, i) => {
      const note = document.createElement("span");
      note.textContent = "♪";
      note.classList.toggle("won", i < score);
      note.style.transitionDelay = `${.5 + i * .18}s`;
      return note;
    }));
    // Start from zero, then move on the next tick so the swing is animated.
    part("needle").style.transform = "rotate(-90deg)";
    part("meter").classList.remove("shown");
    setTimeout(() => {
      part("needle").style.transform = `rotate(${share * 180 - 90}deg)`;
      part("meter").classList.add("shown");
    }, 60);
  }

  function show() {
    const question = questions[current];
    const done = !question;
    part("count").textContent = done ? "Result" : `Question ${current + 1} of ${questions.length}`;
    part("question").textContent = !questions.length ? "Not enough details for a quiz on this one. Spin another song."
      : done ? `You scored ${score} out of ${questions.length}.` : question.text;
    part("meter").hidden = true;
    if (done && questions.length) showMeter();
    part("verdict").textContent = "";
    part("next").hidden = true;
    part("options").replaceChildren(...(question?.options ?? []).map(option => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = option;
      button.addEventListener("click", () => {
        const right = option === question.answer;
        score += right;
        for (const other of part("options").children) {
          other.disabled = true;
          if (other.textContent === question.answer) other.classList.add("right");
        }
        if (!right) button.classList.add("wrong");
        part("verdict").textContent = right ? "Correct!" : `Not quite. It’s ${question.answer}.`;
        part("next").textContent = current + 1 < questions.length ? "Next question" : "See score";
        part("next").hidden = false;
        part("next").focus();
      });
      return button;
    }));
  }

  part("next").onclick = () => { current++; show(); };
  show();
  dialog.showModal();
}
