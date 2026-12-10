'use strict';

(function(){
  function realPlayedSeconds(player, match){
    const matchEnd = (match?.setup?.minutesPerHalf || 40) * 60 * 2;
    let total = 0;

    (player?.intervals || []).forEach(interval => {
      const start = Number(interval.in);
      const end = interval.out == null
        ? matchEnd
        : Number(interval.out);

      if(Number.isFinite(start) && Number.isFinite(end)){
        total += Math.max(0, end - start);
      }
    });

    return total;
  }

  function realPlayerMinutes(player, match){
    const playedSeconds = realPlayedSeconds(player, match);

    if(playedSeconds > 0){
      return Math.round(playedSeconds / 60);
    }

    // Retrocompatibilità con i dati storici senza intervalli.
    const savedMinutes = Number(player?.minutes);
    return Number.isFinite(savedMinutes) && savedMinutes > 0
      ? savedMinutes
      : 0;
  }

  function hasPlayerPlayed(player, match){
    if(realPlayedSeconds(player, match) > 0){
      return true;
    }

    // Nei vecchi dati senza intervalli, usa il minutaggio salvato.
    return Number(player?.minutes) > 0;
  }

  function playerUsageKey(player){
    const firCard = String(player?.firCard || '').trim();

    if(firCard){
      return firCard;
    }

    return `${player?.surname || ''}|${player?.name || ''}`
      .trim()
      .toLocaleLowerCase('it-IT');
  }

  function playerUsageStats(matches){
    const playersByKey = {};

    (matches || []).forEach(match => {
      (match.homePlayers || []).forEach(player => {
        const key = playerUsageKey(player);

        if(!playersByKey[key]){
          playersByKey[key] = {
            TesseraFIR: player.firCard || '',
            Cognome: player.surname || '',
            Nome: player.name || '',
            Presenze: 0,
            Minuti: 0
          };
        }

        const minutes = realPlayerMinutes(player, match);

        if(hasPlayerPlayed(player, match)){
          playersByKey[key].Presenze++;
        }

        playersByKey[key].Minuti += minutes;
      });
    });

    return Object.values(playersByKey).sort((a, b) =>
      String(a.Cognome).localeCompare(String(b.Cognome), 'it') ||
      String(a.Nome).localeCompare(String(b.Nome), 'it')
    );
  }

  function renderPlayerUsageModal(){
    const matches = S.matches || [];
    const players = playerUsageStats(matches);

    const rows = players.length
      ? players.map(player => `
          <tr>
            <td>${esc(`${player.Cognome}${player.Nome ? ' ' + player.Nome : ''}`)}</td>
            <td>${player.Presenze} / ${matches.length}</td>
            <td>${player.Minuti}</td>
          </tr>
        `).join('')
      : '<tr><td colspan="3">Nessun dato disponibile.</td></tr>';

    document.body.insertAdjacentHTML('beforeend', `
      <div class="modal player-usage-modal">
        <div class="modalbox">
          <button id="closePlayerUsage" class="close" aria-label="Chiudi">✕</button>
          <h2>Presenze e minutaggi</h2>
          <p>La presenza conta solo quando il giocatore accumula tempo positivo in campo.</p>

          <div class="player-usage-table-wrap">
            <table class="dashboard-table player-usage-table">
              <thead>
                <tr>
                  <th>Giocatore</th>
                  <th>Presenze / Partite</th>
                  <th>Minuti effettivi</th>
                </tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </div>

          <div class="actions">
            <button id="backToDashboard" class="btn full">
              Torna alla dashboard
            </button>
          </div>
        </div>
      </div>
    `);

    const modal = document.querySelector('.player-usage-modal');
    const closeModal = () => modal.remove();

    document.querySelector('#closePlayerUsage').onclick = closeModal;
    document.querySelector('#backToDashboard').onclick = closeModal;
  }

  /*
   * Converte una data di nascita nel formato GG/MM/AAAA in una data valida.
   * Restituisce null se la data è vuota o non valida.
   */
  function parseBirthDate(value){
    if(!value) return null;

    const parts = String(value).trim().split('/');

    if(parts.length !== 3) return null;

    const day = Number(parts[0]);
    const month = Number(parts[1]);
    const year = Number(parts[2]);

    if(
      !Number.isInteger(day) ||
      !Number.isInteger(month) ||
      !Number.isInteger(year)
    ){
      return null;
    }

    const date = new Date(year, month - 1, day);

    // Impedisce a JavaScript di normalizzare date impossibili,
    // come il 31 febbraio, trasformandole in un'altra data.
    if(
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day
    ){
      return null;
    }

    return date;
  }

  /*
   * Converte la data della partita nel formato AAAA-MM-GG.
   */
  function parseMatchDate(value){
    if(!value) return null;

    const parts = String(value).trim().split('-');

    if(parts.length !== 3) return null;

    const year = Number(parts[0]);
    const month = Number(parts[1]);
    const day = Number(parts[2]);

    if(
      !Number.isInteger(day) ||
      !Number.isInteger(month) ||
      !Number.isInteger(year)
    ){
      return null;
    }

    const date = new Date(year, month - 1, day);

    if(
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day
    ){
      return null;
    }

    return date;
  }

  /*
   * Calcola gli anni compiuti del giocatore alla data della partita.
   */
  function completedAge(birthValue, matchDateValue){
    const birthDate = parseBirthDate(birthValue);
    const matchDate = parseMatchDate(matchDateValue);

    if(!birthDate || !matchDate) return null;

    let age = matchDate.getFullYear() - birthDate.getFullYear();

    const birthdayNotReached =
      matchDate.getMonth() < birthDate.getMonth() ||
      (
        matchDate.getMonth() === birthDate.getMonth() &&
        matchDate.getDate() < birthDate.getDate()
      );

    if(birthdayNotReached){
      age--;
    }

    return age >= 0 ? age : null;
  }

  /*
   * Crea statistiche per giocatori distinti realmente entrati in campo.
   *
   * Per assegnare ogni persona a una sola fascia, l'età viene valutata
   * alla data della sua prima partita giocata nello storico.
   */
  function ageParticipationStats(matches){
    const playersByKey = new Map();

    (matches || []).forEach(match => {
      const matchDate = String(match?.setup?.date || '').trim();

      (match.homePlayers || []).forEach(player => {
        if(!hasPlayerPlayed(player, match)) return;

        const key = playerUsageKey(player);

        if(!playersByKey.has(key)){
          playersByKey.set(key, {
            TesseraFIR: player.firCard || '',
            Cognome: player.surname || '',
            Nome: player.name || '',
            Nascita: player.birth || '',
            PrimaPartita: matchDate
          });

          return;
        }

        const existing = playersByKey.get(key);

        // Conserva la prima data di partita giocata, anche se lo storico
        // non è già ordinato cronologicamente.
        if(
          matchDate &&
          (!existing.PrimaPartita || matchDate < existing.PrimaPartita)
        ){
          existing.PrimaPartita = matchDate;

          // Se il record iniziale non aveva la nascita ma questo sì,
          // conserva la data disponibile.
          if(player.birth){
            existing.Nascita = player.birth;
          }
        } else if(!existing.Nascita && player.birth){
          existing.Nascita = player.birth;
        }
      });
    });

    const stats = {
      totale: playersByKey.size,
      under20: [],
      under23: [],
      over23: [],
      datiMancanti: []
    };

    playersByKey.forEach(player => {
      const age = completedAge(player.Nascita, player.PrimaPartita);

      if(age === null){
        stats.datiMancanti.push(player);
      } else if(age < 20){
        stats.under20.push(player);
      } else if(age <= 23){
        // Under 23: dai 20 ai 23 anni compiuti inclusi.
        stats.under23.push(player);
      } else {
        stats.over23.push(player);
      }
    });

    const sortPlayers = list => list.sort((a, b) =>
      String(a.Cognome).localeCompare(String(b.Cognome), 'it') ||
      String(a.Nome).localeCompare(String(b.Nome), 'it')
    );

    sortPlayers(stats.under20);
    sortPlayers(stats.under23);
    sortPlayers(stats.over23);
    sortPlayers(stats.datiMancanti);

    return stats;
  }

  /*
   * Disegna la tabella di una fascia d'età nel popup.
   */
  function agePlayerRows(players, emptyMessage){
    if(!players.length){
      return `<tr><td colspan="3">${emptyMessage}</td></tr>`;
    }

    return players.map(player => {
      const fullName =
        `${player.Cognome}${player.Nome ? ` ${player.Nome}` : ''}`.trim();

      const age = completedAge(player.Nascita, player.PrimaPartita);

      return `
        <tr>
          <td>${esc(fullName || 'Nome non disponibile')}</td>
          <td>${esc(player.Nascita || 'Non disponibile')}</td>
          <td>${age === null ? '—' : age}</td>
        </tr>
      `;
    }).join('');
  }

  /*
   * Apre il popup con conteggi e percentuali per fascia d'età.
   */
  function renderAgeParticipationModal(){
    const stats = ageParticipationStats(S.matches || []);
    const total = stats.totale;

    const percentage = count => total
      ? (count * 100 / total).toFixed(1)
      : '0.0';

    document.body.insertAdjacentHTML('beforeend', `
      <div class="modal age-participation-modal">
        <div class="modalbox">
          <button
            id="closeAgeParticipation"
            class="close"
            aria-label="Chiudi"
          >
            ✕
          </button>

          <h2>Partecipazione per età</h2>

          <p>
            Giocatori distinti entrati in campo:
            <strong>${total}</strong>
          </p>

          <p class="age-participation-note">
            L'età è calcolata alla prima partita giocata nello storico.
            Le percentuali sono sul totale dei giocatori distinti entrati
            in campo. Chi non ha una data di nascita valida è incluso nel
            totale, ma non può essere assegnato a una fascia.
          </p>

          <div class="age-participation-summary">
            <section class="card">
              <h3>Under 20</h3>
              <p>
                <strong>${stats.under20.length}</strong>
                / ${total}
                (${percentage(stats.under20.length)}%)
              </p>

              <div class="age-participation-table-wrap">
                <table class="dashboard-table age-participation-table">
                  <thead>
                    <tr>
                      <th>Giocatore</th>
                      <th>Nascita</th>
                      <th>Età</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${agePlayerRows(
                      stats.under20,
                      'Nessun giocatore Under 20.'
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section class="card">
              <h3>Under 23 (20–23 anni compiuti)</h3>
              <p>
                <strong>${stats.under23.length}</strong>
                / ${total}
                (${percentage(stats.under23.length)}%)
              </p>

              <div class="age-participation-table-wrap">
                <table class="dashboard-table age-participation-table">
                  <thead>
                    <tr>
                      <th>Giocatore</th>
                      <th>Nascita</th>
                      <th>Età</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${agePlayerRows(
                      stats.under23,
                      'Nessun giocatore Under 23.'
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section class="card age-participation-extra">
              <p>
                Oltre 23 anni: <strong>${stats.over23.length}</strong>
              </p>
              <p>
                Data di nascita mancante o non valida:
                <strong>${stats.datiMancanti.length}</strong>
              </p>
            </section>
          </div>

          <div class="actions">
            <button id="backFromAgeParticipation" class="btn full">
              Torna alla dashboard
            </button>
          </div>
        </div>
      </div>
    `);

    const modal = document.querySelector('.age-participation-modal');
    const closeModal = () => modal.remove();

    document.querySelector('#closeAgeParticipation').onclick = closeModal;
    document.querySelector('#backFromAgeParticipation').onclick = closeModal;
  }

  const originalPlayerStats = window.playerStats;

  if(typeof originalPlayerStats === 'function'){
    window.playerStats = function(matches){
      const stats = originalPlayerStats(matches);
      const usageByKey = new Map(
        playerUsageStats(matches).map(player => [
          player.TesseraFIR ||
            `${player.Cognome}|${player.Nome}`.toLocaleLowerCase('it-IT'),
          player
        ])
      );

      stats.forEach(player => {
        const key = player.TesseraFIR ||
          `${player.Cognome}|${player.Nome}`.toLocaleLowerCase('it-IT');
        const usage = usageByKey.get(key);

        if(usage){
          player.Presenze = usage.Presenze;
          player.Minuti = usage.Minuti;
        }
      });

      return stats;
    };
  }

  const originalShowDashboard = window.showDashboard;

  if(typeof originalShowDashboard === 'function'){
    window.showDashboard = function(){
      originalShowDashboard();

      const dashboard = document.querySelector('#app');
      if(!dashboard) return;

      const historyButton = [...dashboard.querySelectorAll('button')]
        .find(button => button.textContent.includes('Torna allo storico'));

      if(!historyButton || dashboard.querySelector('#playerUsageBtn')){
        return;
      }

      // Pulsante già presente per il dettaglio di presenze e minuti.
      const usageSection = document.createElement('section');
      usageSection.className = 'card';
      usageSection.innerHTML = `
        <button id="playerUsageBtn" class="btn full">
          👥 Presenze e minutaggi giocatori
        </button>
      `;

      // Nuovo pulsante per il riepilogo delle fasce d'età.
      const ageSection = document.createElement('section');
      ageSection.className = 'card';
      ageSection.innerHTML = `
        <button id="ageParticipationBtn" class="btn full">
          🏉 Giocatori Under 20 / Under 23
        </button>
      `;

      const dashboardFooter = historyButton.closest('section');

      // Posiziona i due pulsanti, in quest'ordine, prima del ritorno allo storico.
      dashboardFooter?.before(usageSection);
      usageSection.after(ageSection);

      document.querySelector('#playerUsageBtn').onclick =
        renderPlayerUsageModal;

      document.querySelector('#ageParticipationBtn').onclick =
        renderAgeParticipationModal;
    };
  }

  // Stili essenziali dei popup e delle relative tabelle.
  const style = document.createElement('style');
  style.textContent = `
    .player-usage-modal .modalbox,
    .age-participation-modal .modalbox{
      max-width:760px;
    }

    .player-usage-table-wrap,
    .age-participation-table-wrap{
      overflow-x:auto;
    }

    .player-usage-table,
    .age-participation-table{
      width:100%;
      margin-top:12px;
    }

    .age-participation-note{
      font-size:.9rem;
      line-height:1.45;
      opacity:.85;
    }

    .age-participation-summary{
      display:grid;
      gap:12px;
    }

    .age-participation-extra p{
      margin:.35em 0;
    }
  `;
  document.head.appendChild(style);
})();