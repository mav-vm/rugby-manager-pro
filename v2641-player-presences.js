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

    // Retrocompatibilità con dati storici privi di intervalli.
    const savedMinutes = Number(player?.minutes);
    return Number.isFinite(savedMinutes) && savedMinutes > 0
      ? savedMinutes
      : 0;
  }

  function hasPlayerPlayed(player, match){
    if(realPlayedSeconds(player, match) > 0){
      return true;
    }

    // Retrocompatibilità: considera giocato solo un vecchio minutaggio positivo.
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

      const section = document.createElement('section');
      section.className = 'card';
      section.innerHTML = `
        <button id="playerUsageBtn" class="btn full">
          👥 Presenze e minutaggi giocatori
        </button>
      `;

      historyButton.closest('section')?.before(section);
      document.querySelector('#playerUsageBtn').onclick = renderPlayerUsageModal;
    };
  }

  const style = document.createElement('style');
  style.textContent = `
    .player-usage-modal .modalbox{ max-width:760px; }
    .player-usage-table-wrap{ overflow-x:auto; }
    .player-usage-table{ width:100%; margin-top:12px; }
  `;
  document.head.appendChild(style);
})();