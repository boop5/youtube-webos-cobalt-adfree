// SPDX-License-Identifier: GPL-3.0-only
import { resolveSupportedLanguage } from './resolve-language.mjs';

// The sidebar needs these labels in the early preload, before the settings UI.
const keys = [
  'title', 'enter', 'shuffle', 'loading', 'retry',
  'empty', 'unavailable', 'signin',
  'mix', 'because', 'subscriptions', 'back', 'more', 'further'
];
const labels = {
  en: [
    "Discover", "Press OK for suggestions based on your watch history", "Shuffle", "Loading suggestions…", "Try again",
    "No more suggestions from your history or subscriptions.", "Suggestions are unavailable right now.",
    "Sign in to YouTube to see personal suggestions.",
    "Surprise me", "Inspired by", "From your subscriptions", "Back", "Show more", "More to discover"
  ],
  de: [
    "Entdecken", "OK drücken, um Vorschläge aus deinem Verlauf zu laden", "Neu mischen", "Vorschläge werden geladen …", "Erneut versuchen",
    "Keine weiteren Vorschläge aus deinem Verlauf oder deinen Abos gefunden.", "Vorschläge können momentan nicht geladen werden.",
    "Melde dich bei YouTube an, um persönliche Vorschläge zu sehen.",
    "Überrasch mich", "Passend zu", "Aus deinen Abos", "Zurück", "Mehr anzeigen", "Weitere Entdeckungen"
  ],
  bg: [
    "Откриване", "Натисни OK за предложения според гледаните видеоклипове", "Разбъркай", "Предложенията се зареждат…", "Опитай отново",
    "Няма повече предложения от историята и абонаментите ти.", "В момента предложенията не са налични.",
    "Влез в YouTube за персонализирани предложения.",
    "Изненадай ме", "Подобни на", "От абонаментите ти", "Назад", "Покажи още", "Още открития"
  ],
  cs: [
    "Objevovat", "Stisknutím OK zobrazíš návrhy podle historie sledování", "Zamíchat", "Načítání návrhů…", "Zkusit znovu",
    "V historii ani odběrech už nejsou další návrhy.", "Návrhy teď nejsou k dispozici.",
    "Přihlas se na YouTube a zobrazí se ti osobní doporučení.",
    "Překvap mě", "Podobné videu", "Z tvých odběrů", "Zpět", "Zobrazit více", "Další objevy"
  ],
  da: [
    "Gå på opdagelse", "Tryk på OK for at få forslag ud fra din afspilningshistorik", "Bland igen", "Indlæser forslag…", "Prøv igen",
    "Der er ikke flere forslag fra din historik eller dine abonnementer.", "Forslag er ikke tilgængelige lige nu.",
    "Log ind på YouTube for at få personlige forslag.",
    "Overrask mig", "Inspireret af", "Fra dine abonnementer", "Tilbage", "Vis mere", "Mere at opdage"
  ],
  el: [
    "Εξερεύνηση", "Πάτησε OK για προτάσεις με βάση το ιστορικό παρακολούθησης", "Ανακάτεμα", "Φόρτωση προτάσεων…", "Δοκίμασε ξανά",
    "Δεν υπάρχουν άλλες προτάσεις από το ιστορικό ή τις εγγραφές σου.", "Οι προτάσεις δεν είναι διαθέσιμες αυτήν τη στιγμή.",
    "Συνδέσου στο YouTube για προσωπικές προτάσεις.",
    "Κάνε μου έκπληξη", "Παρόμοια με το βίντεο", "Από τις εγγραφές σου", "Πίσω", "Εμφάνιση περισσότερων", "Περισσότερες ανακαλύψεις"
  ],
  es: [
    "Descubrir", "Pulsa OK para ver sugerencias según tu historial de reproducciones", "Mezclar", "Cargando sugerencias…", "Volver a intentarlo",
    "No hay más sugerencias de tu historial ni de tus suscripciones.", "Las sugerencias no están disponibles en este momento.",
    "Inicia sesión en YouTube para ver sugerencias personalizadas.",
    "Sorpréndeme", "Vídeos similares a", "De tus suscripciones", "Atrás", "Mostrar más", "Más por descubrir"
  ],
  fi: [
    "Löydä uutta", "Näet katseluhistoriaasi perustuvat ehdotukset painamalla OK", "Sekoita", "Ladataan ehdotuksia…", "Yritä uudelleen",
    "Historiastasi tai tilauksistasi ei löytynyt enempää ehdotuksia.", "Ehdotuksia ei ole juuri nyt saatavilla.",
    "Kirjaudu YouTubeen nähdäksesi henkilökohtaisia ehdotuksia.",
    "Yllätä minut", "Ehdotusten pohjana", "Tilauksistasi", "Takaisin", "Näytä lisää", "Lisää löydettävää"
  ],
  fr: [
    "Découvrir", "Appuyez sur OK pour des suggestions basées sur votre historique", "Mélanger", "Chargement des suggestions…", "Réessayer",
    "Aucune autre suggestion à partir de votre historique ou de vos abonnements.", "Les suggestions sont indisponibles pour le moment.",
    "Connectez-vous à YouTube pour voir des suggestions personnalisées.",
    "Surprenez-moi", "Vidéos similaires à", "Vos abonnements", "Retour", "Afficher plus", "À découvrir aussi"
  ],
  hr: [
    "Otkrij", "Pritisni OK za prijedloge na temelju povijesti gledanja", "Promiješaj", "Učitavanje prijedloga…", "Pokušaj ponovno",
    "Nema više prijedloga iz povijesti gledanja ni iz pretplata.", "Prijedlozi trenutačno nisu dostupni.",
    "Prijavi se na YouTube za prilagođene prijedloge.",
    "Iznenadi me", "Slično videozapisu", "Iz tvojih pretplata", "Natrag", "Prikaži više", "Još za otkriti"
  ],
  hu: [
    "Felfedezés", "Nyomd meg az OK gombot a megtekintési előzményeid alapján készült ajánlásokhoz", "Keverés", "Ajánlások betöltése…", "Újra",
    "Nincs több ajánlás az előzményeid vagy a feliratkozásaid alapján.", "Az ajánlások jelenleg nem érhetők el.",
    "Jelentkezz be a YouTube-ra a személyre szabott ajánlásokért.",
    "Lepj meg", "Ez a videó ihlette", "A feliratkozásaidból", "Vissza", "Továbbiak", "További felfedeznivalók"
  ],
  id: [
    "Jelajahi", "Tekan OK untuk melihat saran berdasarkan histori tontonan", "Acak", "Memuat saran…", "Coba lagi",
    "Tidak ada lagi saran dari histori tontonan atau langgananmu.", "Saran tidak tersedia saat ini.",
    "Login ke YouTube untuk melihat saran yang dipersonalisasi.",
    "Beri saya kejutan", "Terinspirasi dari", "Dari channel langgananmu", "Kembali", "Tampilkan lainnya", "Jelajahi lebih banyak"
  ],
  it: [
    "Scopri", "Premi OK per vedere suggerimenti basati sulla cronologia", "Mescola", "Caricamento dei suggerimenti…", "Riprova",
    "Non ci sono altri suggerimenti dalla cronologia o dalle iscrizioni.", "I suggerimenti non sono disponibili al momento.",
    "Accedi a YouTube per vedere suggerimenti personalizzati.",
    "Sorprendimi", "Video simili a", "Dalle tue iscrizioni", "Indietro", "Mostra altro", "Altro da scoprire"
  ],
  ja: [
    "見つける", "OK を押して再生履歴に基づくおすすめを表示", "シャッフル", "おすすめを読み込んでいます…", "もう一度試す",
    "再生履歴や登録チャンネルからのおすすめは以上です。", "現在、おすすめを表示できません。",
    "YouTube にログインすると、あなたに合ったおすすめが表示されます。",
    "おまかせ", "おすすめのきっかけになった動画", "登録チャンネルから", "戻る", "もっと見る", "さらに見つける"
  ],
  ko: [
    "탐색", "OK를 눌러 시청 기록에 맞는 추천 동영상을 확인하세요", "다시 섞기", "추천 동영상 불러오는 중…", "다시 시도",
    "시청 기록이나 구독 채널에서 더 이상 추천할 동영상이 없습니다.", "지금은 추천 동영상을 불러올 수 없습니다.",
    "맞춤 추천을 보려면 YouTube에 로그인하세요.",
    "색다른 추천", "추천 기준이 된 동영상", "구독 채널 동영상", "뒤로", "더보기", "더 많은 동영상 탐색"
  ],
  nb: [
    "Oppdag", "Trykk på OK for å få forslag basert på seerloggen din", "Bland på nytt", "Laster inn forslag…", "Prøv igjen",
    "Ingen flere forslag fra seerloggen eller abonnementene dine.", "Forslag er ikke tilgjengelige akkurat nå.",
    "Logg på YouTube for å få personlige forslag.",
    "Overrask meg", "Inspirert av", "Fra abonnementene dine", "Tilbake", "Vis mer", "Mer å oppdage"
  ],
  nl: [
    "Ontdekken", "Druk op OK voor suggesties op basis van je kijkgeschiedenis", "Opnieuw mixen", "Suggesties laden…", "Opnieuw proberen",
    "Geen suggesties meer uit je kijkgeschiedenis of abonnementen.", "Suggesties zijn momenteel niet beschikbaar.",
    "Log in bij YouTube voor persoonlijke suggesties.",
    "Verras me", "Geïnspireerd door", "Uit je abonnementen", "Terug", "Meer tonen", "Meer te ontdekken"
  ],
  pl: [
    "Odkrywaj", "Naciśnij OK, by zobaczyć propozycje na podstawie historii oglądania", "Wymieszaj", "Wczytywanie propozycji…", "Spróbuj ponownie",
    "Brak dalszych propozycji z historii oglądania lub subskrypcji.", "Propozycje są teraz niedostępne.",
    "Zaloguj się w YouTube, by zobaczyć spersonalizowane propozycje.",
    "Zaskocz mnie", "Podobne do filmu", "Z Twoich subskrypcji", "Wstecz", "Pokaż więcej", "Więcej do odkrycia"
  ],
  pt: [
    "Descobrir", "Prime OK para ver sugestões com base no teu histórico de visualizações", "Baralhar", "A carregar sugestões…", "Tentar novamente",
    "Não há mais sugestões do teu histórico ou das tuas subscrições.", "As sugestões estão indisponíveis de momento.",
    "Inicia sessão no YouTube para veres sugestões personalizadas.",
    "Surpreende-me", "Vídeos semelhantes a", "Das tuas subscrições", "Voltar", "Mostrar mais", "Mais para descobrir"
  ],
  "pt-br": [
    "Descobrir", "Pressione OK para ver sugestões com base no seu histórico de exibição", "Embaralhar", "Carregando sugestões…", "Tentar de novo",
    "Não há mais sugestões do seu histórico ou das suas inscrições.", "As sugestões não estão disponíveis no momento.",
    "Faça login no YouTube para ver sugestões personalizadas.",
    "Surpreenda-me", "Vídeos parecidos com", "Das suas inscrições", "Voltar", "Mostrar mais", "Mais para descobrir"
  ],
  ro: [
    "Descoperă", "Apasă OK pentru sugestii bazate pe istoricul vizionărilor", "Amestecă", "Se încarcă sugestiile…", "Încearcă din nou",
    "Nu mai există sugestii din istoric sau din abonamente.", "Sugestiile nu sunt disponibile momentan.",
    "Conectează-te la YouTube pentru sugestii personalizate.",
    "Surprinde-mă", "Videoclipuri similare cu", "Din abonamentele tale", "Înapoi", "Afișează mai multe", "Mai multe de descoperit"
  ],
  ru: [
    "Открытия", "Нажмите OK, чтобы увидеть рекомендации по истории просмотра", "Перемешать", "Загрузка рекомендаций…", "Повторить",
    "Больше нет рекомендаций по истории просмотра или подпискам.", "Рекомендации сейчас недоступны.",
    "Войдите в аккаунт YouTube, чтобы увидеть личные рекомендации.",
    "Удиви меня", "Похожие на видео", "Из ваших подписок", "Назад", "Показать ещё", "Ещё больше открытий"
  ],
  sk: [
    "Objavovať", "Stlačením OK zobrazíš návrhy podľa histórie pozerania", "Zamiešať", "Načítavajú sa návrhy…", "Skúsiť znova",
    "V histórii ani odberoch už nie sú ďalšie návrhy.", "Návrhy momentálne nie sú k dispozícii.",
    "Prihlás sa do služby YouTube a zobrazia sa ti osobné odporúčania.",
    "Prekvap ma", "Podobné videu", "Z tvojich odberov", "Späť", "Zobraziť viac", "Ďalšie objavy"
  ],
  sr: [
    "Откриј", "Притисни OK за предлоге на основу историје гледања", "Измешај", "Учитавање предлога…", "Покушај поново",
    "Нема више предлога из историје гледања или са канала које пратиш.", "Предлози тренутно нису доступни.",
    "Пријави се на YouTube за прилагођене предлоге.",
    "Изненади ме", "Слично видеу", "Са канала које пратиш", "Назад", "Прикажи још", "Још открића"
  ],
  sv: [
    "Upptäck", "Tryck på OK för att få förslag utifrån din visningshistorik", "Blanda igen", "Läser in förslag…", "Försök igen",
    "Inga fler förslag från din historik eller dina prenumerationer.", "Förslag är inte tillgängliga just nu.",
    "Logga in på YouTube för att se personliga förslag.",
    "Överraska mig", "Inspirerat av", "Från dina prenumerationer", "Tillbaka", "Visa mer", "Mer att upptäcka"
  ],
  tr: [
    "Keşfet", "İzleme geçmişine göre öneriler görmek için OK tuşuna bas", "Karıştır", "Öneriler yükleniyor…", "Tekrar dene",
    "Geçmişinden veya aboneliklerinden başka öneri bulunamadı.", "Öneriler şu anda kullanılamıyor.",
    "Kişisel öneriler görmek için YouTube'da oturum aç.",
    "Beni şaşırt", "Önerilere ilham veren video", "Aboneliklerinden", "Geri", "Daha fazla göster", "Keşfedilecek daha fazlası"
  ],
  uk: [
    "Відкриття", "Натисніть OK, щоб побачити рекомендації на основі історії переглядів", "Перемішати", "Завантаження рекомендацій…", "Спробувати ще раз",
    "Більше немає рекомендацій з історії переглядів або підписок.", "Рекомендації наразі недоступні.",
    "Увійдіть у YouTube, щоб бачити персоналізовані рекомендації.",
    "Здивуй мене", "Схожі на відео", "З ваших підписок", "Назад", "Показати ще", "Інші відкриття"
  ],
  vi: [
    "Khám phá", "Nhấn OK để xem gợi ý dựa trên nhật ký xem", "Trộn lại", "Đang tải gợi ý…", "Thử lại",
    "Không còn gợi ý nào từ nhật ký xem hoặc các kênh bạn đăng ký.", "Hiện không có gợi ý nào.",
    "Đăng nhập vào YouTube để xem gợi ý dành riêng cho bạn.",
    "Tạo bất ngờ cho tôi", "Lấy cảm hứng từ", "Từ các kênh bạn đăng ký", "Quay lại", "Hiện thêm", "Khám phá thêm"
  ]
};

export const discoverLanguages = Object.keys(labels);

export function discoverText(key, languages = navigator.languages?.length ? navigator.languages : [navigator.language]) {
  const language = resolveSupportedLanguage(languages, discoverLanguages);
  const index = keys.indexOf(key);
  return labels[language][index] || labels.en[index] || key;
}
