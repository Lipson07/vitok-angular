import { Component } from '@angular/core';

@Component({
  template: `
    <article class="panel stack credits">
      <h1>Авторы и лицензии</h1>
      <section>
        <h2>Гимнопедия № 1 и № 3</h2>
        <p>Эрик Сати. Аранжировка и исполнение — Kevin MacLeod (Incompetech). Полные записи перекодированы в MP3.</p>
        <p><a href="https://commons.wikimedia.org/wiki/File:Gymnopedie_No._1_(ISRC_USUAN1100787).mp3">Запись № 1</a> · <a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a></p>
        <p><a href="https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100785">Запись № 3</a> · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a></p>
      </section>
      <section>
        <h2>Big Buck Bunny</h2>
        <p>© 2008 Blender Foundation, www.bigbuckbunny.org. Первые 30 секунд фильма перекодированы в MP4, обложка обрезана из кадра.</p>
        <p><a href="https://github.com/bower-media-samples/big-buck-bunny-1080p-60fps-30s">Исходный фрагмент</a> · <a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a></p>
      </section>
    </article>
  `,
})
export class CreditsPage {}
