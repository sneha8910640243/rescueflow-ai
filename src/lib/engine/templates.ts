import type { DeliverySlot, Language } from "@/lib/types";
import type { BrandTone } from "@/lib/brands/config";

export function slotLabel(slot: DeliverySlot, lang: Language): string {
  const map: Record<DeliverySlot, Record<Language, string>> = {
    morning: { en: "morning", hi: "सुबह", hinglish: "subah (morning)", ta: "காலை" },
    afternoon: { en: "afternoon", hi: "दोपहर", hinglish: "dopahar (afternoon)", ta: "மதியம்" },
    evening: { en: "evening", hi: "शाम", hinglish: "shaam (evening)", ta: "மாலை" },
  };
  return map[slot][lang];
}

function greeting(name: string | null | undefined, lang: Language, tone: BrandTone): string {
  const n = name && name.trim() ? name.trim().split(" ")[0] : "";
  if (lang === "hi") {
    return n ? `नमस्ते ${n} जी,` : "नमस्ते,";
  }
  if (lang === "ta") {
    return n ? `வணக்கம் ${n},` : "வணக்கம்,";
  }
  if (lang === "hinglish") {
    if (tone === "formal_polite") return n ? `Namaste ${n} ji,` : "Namaste,";
    return n ? `Hi ${n},` : "Hi,";
  }
  return n ? `Hello ${n},` : "Hello,";
}

export function buildInitialOutreach(params: {
  lang: Language;
  tone: BrandTone;
  customerName?: string | null;
  brand: string;
  awb: string;
  reasonCode: string;
  codAmount: number;
}): string {
  const { lang, tone, customerName, brand, awb, reasonCode, codAmount } = params;
  const g = greeting(customerName, lang, tone);

  if (lang === "hi") {
    if (reasonCode === "ADDRESS_ISSUE") {
      return `${g} ${brand} का आपका ऑर्डर (${awb}) पते की समस्या के कारण डिलीवर नहीं हो पाया। कृपया पूरा पता भेजें: मकान नंबर, लैंडमार्क और 6 अंकों का पिनकोड। (मैसेज बंद करने के लिए STOP लिखें।)`;
    }
    if (reasonCode === "COD_NOT_READY") {
      return `${g} ${brand} का आपका ₹${codAmount} COD ऑर्डर (${awb}) आज डिलीवर नहीं हो पाया। क्या आप ऑनलाइन भुगतान (prepaid लिंक) करना चाहेंगे या नया डिलीवरी स्लॉट चुनेंगे? (STOP लिखकर बंद कर सकते हैं।)`;
    }
    if (reasonCode === "CUSTOMER_REFUSED") {
      return `${g} ${brand} का आपका ऑर्डर (${awb}) आज स्वीकार नहीं हुआ। क्या आप इसे फिर से डिलीवर करवाना चाहते हैं या रिटर्न (RTO) कन्फर्म करना चाहते हैं? (STOP लिखकर बंद करें।)`;
    }
    return `${g} ${brand} का आपका ऑर्डर (${awb}) आज डिलीवर नहीं हो पाया। कृपया बताएं आप किस दिन और समय (सुबह, दोपहर या शाम) पर डिलीवरी चाहते हैं? (रविवार छोड़कर अगले 3 दिन। STOP लिखकर बंद करें।)`;
  }

  if (lang === "ta") {
    if (reasonCode === "ADDRESS_ISSUE") {
      return `${g} உங்கள் ${brand} ஆர்டர் (${awb}) முகவரி சிக்கலால் டெலிவரி செய்ய முடியவில்லை. வீட்டு எண், அடையாளம் (landmark), மற்றும் 6 இலக்க பின்கோடை அனுப்பவும். (நிறுத்த STOP என அனுப்பவும்.)`;
    }
    if (reasonCode === "COD_NOT_READY") {
      return `${g} உங்கள் ${brand} ₹${codAmount} COD ஆர்டர் (${awb}) டெலிவரி செய்ய முடியவில்லை. ஆன்லைனில் செலுத்த விருப்பமா அல்லது வேறு டெலிவரி நேரம் வேண்டுமா? (STOP என அனுப்பி நிறுத்தலாம்.)`;
    }
    if (reasonCode === "CUSTOMER_REFUSED") {
      return `${g} உங்கள் ${brand} ஆர்டர் (${awb}) ஏற்கப்படவில்லை. மீண்டும் டெலிவரி செய்யலாமா அல்லது திருப்பி அனுப்ப (RTO) வேண்டுமா? (STOP என அனுப்பி நிறுத்தலாம்.)`;
    }
    return `${g} உங்கள் ${brand} ஆர்டர் (${awb}) இன்று டெலிவரி செய்ய முடியவில்லை. அடுத்த 3 நாட்களில் (ஞாயிறு தவிர) எந்த நாள் மற்றும் நேரம் (காலை/மதியம்/மாலை) சரி? (STOP என அனுப்பி நிறுத்தலாம்.)`;
  }

  if (lang === "hinglish") {
    if (reasonCode === "ADDRESS_ISSUE") {
      return `${g} ${brand} ka aapka order (${awb}) address issue ki wajah se deliver nahi ho paya. Please apna complete address share karein: house/flat no., landmark aur 6-digit pincode. (Reply STOP to opt out.)`;
    }
    if (reasonCode === "COD_NOT_READY") {
      return `${g} ${brand} ka aapka ₹${codAmount} COD order (${awb}) deliver nahi ho paya. Kya aap online pay (prepaid link) karna chahenge ya re-attempt schedule karein? (Reply STOP to opt out.)`;
    }
    if (reasonCode === "CUSTOMER_REFUSED") {
      return `${g} ${brand} ka aapka order (${awb}) refuse hua tha. Kya aapko yeh order chahiye (new slot) ya return (RTO) confirm karein? (Reply STOP to opt out.)`;
    }
    return `${g} ${brand} ka aapka order (${awb}) deliver nahi ho paya. Please batayein kab aur kis slot (subah/dopahar/shaam) mein deliver karein? (Today to 3 days, no Sundays. Reply STOP to opt out.)`;
  }

  if (reasonCode === "ADDRESS_ISSUE") {
    return `${g} Your ${brand} order (${awb}) could not be delivered due to an address issue. Please share your complete address including house/flat number, a nearby landmark, and a valid 6-digit pincode. (Reply STOP to opt out.)`;
  }
  if (reasonCode === "COD_NOT_READY") {
    return `${g} Your ${brand} COD order (${awb}) for INR ${codAmount} could not be completed. Would you like an online prepaid payment link, or would you prefer to reschedule delivery? (Reply STOP to opt out.)`;
  }
  if (reasonCode === "CUSTOMER_REFUSED") {
    return `${g} Your ${brand} order (${awb}) was marked as refused on the last attempt. Would you like us to re-attempt delivery or confirm a return to origin (RTO)? (Reply STOP to opt out.)`;
  }
  return `${g} We could not deliver your ${brand} order (${awb}) on the last attempt. Which day (today to 3 days ahead, excluding Sunday) and slot (morning, afternoon, or evening) works best for a re-attempt? (Reply STOP to opt out.)`;
}

export function buildConfirmationPrompt(lang: Language, summary: string): string {
  if (lang === "hi") return `कृपया पुष्टि करें: ${summary}। क्या यह सही है? (हाँ / नहीं)`;
  if (lang === "ta") return `தயவுசெய்து உறுதிப்படுத்தவும்: ${summary}. இது சரியா? (ஆம் / இல்லை)`;
  if (lang === "hinglish") return `Please confirm karein: ${summary}. Kya yeh sahi hai? (Haan / Nahi)`;
  return `Please confirm: ${summary}. Is this correct? (Yes / No)`;
}

export function buildActionSuccessMessage(
  lang: Language,
  actionType: "reattempt" | "address_update" | "prepaid" | "rto" | "opt_out",
  details: { date?: string; slot?: DeliverySlot; line1?: string; landmark?: string; pincode?: string; paymentLink?: string | null }
): string {
  if (actionType === "reattempt") {
    const s = details.slot ? slotLabel(details.slot, lang) : "";
    // Explicitly clarify delivery is SCHEDULED, not yet delivered!
    if (lang === "hi")
      return `धन्यवाद! आपकी री-अटेम्प्ट डिलीवरी ${details.date} (${s}) के लिए शेड्यूल कर दी गई है। यह अभी डिलीवर नहीं हुआ है; कूरियर पार्टनर चुने हुए समय पर प्रयास करेगा।`;
    if (lang === "ta")
      return `நன்றி! உங்கள் மறு-முயற்சி டெலிவரி ${details.date} (${s}) அன்று திட்டமிடப்பட்டுள்ளது. இது இன்னும் டெலிவரி செய்யப்படவில்லை; கூரியர் தேர்ந்தெடுத்த நேரத்தில் வருவார்.`;
    if (lang === "hinglish")
      return `Thank you! Aapka re-attempt ${details.date} (${s}) ke liye schedule ho gaya hai. Note: abhi delivery schedule hui hai, delivered nahi hui hai.`;
    return `Thank you! Your delivery re-attempt is scheduled for ${details.date} (${s}). Note: this confirms scheduling only; delivery has not been completed yet.`;
  }

  if (actionType === "address_update") {
    if (lang === "hi")
      return `धन्यवाद! आपका पता अपडेट कर दिया गया है: ${details.line1}, लैंडमार्क: ${details.landmark}, पिनकोड: ${details.pincode}। अगले डिलीवरी प्रयास में यही पता उपयोग होगा।`;
    if (lang === "ta")
      return `நன்றி! உங்கள் முகவரி புதுப்பிக்கப்பட்டது: ${details.line1}, அடையாளம்: ${details.landmark}, பின்கோடு: ${details.pincode}. அடுத்த டெலிவரி முயற்சியில் இது பயன்படுத்தப்படும்.`;
    if (lang === "hinglish")
      return `Thank you! Aapka address update ho gaya hai: ${details.line1}, landmark: ${details.landmark}, pincode: ${details.pincode}. Next attempt par yahi address courier ko dikhega.`;
    return `Thank you! Your delivery address has been updated to: ${details.line1}, Landmark: ${details.landmark}, Pincode: ${details.pincode}.`;
  }

  if (actionType === "prepaid") {
    const link = details.paymentLink ? ` ${details.paymentLink}` : "";
    if (lang === "hi")
      return `आपका ऑर्डर ऑनलाइन भुगतान (prepaid) मोड में बदल दिया गया है। भुगतान लिंक:${link}`;
    if (lang === "ta")
      return `உங்கள் ஆர்டர் ஆன்லைன் கட்டண (prepaid) முறைக்கு மாற்றப்பட்டுள்ளது. கட்டண இணைப்பு:${link}`;
    if (lang === "hinglish")
      return `Aapka order prepaid mode mein switch ho gaya hai. Payment link:${link}`;
    return `Your order has been switched to prepaid payment mode. Payment link:${link}`;
  }

  if (actionType === "rto") {
    if (lang === "hi")
      return `आपकी पुष्टि के अनुसार ऑर्डर की वापसी (RTO) दर्ज कर दी गई है। सहायता के लिए हमारी टीम से संपर्क कर सकते हैं।`;
    if (lang === "ta")
      return `உங்கள் உறுதிப்படுத்தலின்படி ஆர்டர் திருப்பி அனுப்ப (RTO) பதிவு செய்யப்பட்டது.`;
    if (lang === "hinglish")
      return `Aapke confirmation ke baad return to origin (RTO) confirm kar diya gaya hai.`;
    return `Return to origin (RTO) has been confirmed for this shipment as requested.`;
  }

  // opt_out
  if (lang === "hi")
    return `आपका नंबर ऑप्ट-आउट कर दिया गया है। अब हम आपको इस ऑर्डर के लिए कोई और मैसेज नहीं भेजेंगे।`;
  if (lang === "ta")
    return `நீங்கள் செய்திகளிலிருந்து நீக்கப்பட்டுவிட்டீர்கள் (opted out). இனி உங்களுக்கு செய்திகள் அனுப்பப்பட மாட்டாது.`;
  if (lang === "hinglish")
    return `Aapko opt-out kar diya gaya hai. Ab hum aapko aage koi automated message nahi bhejenge.`;
  return `You have been opted out. We will not send you any further automated messages for this shipment.`;
}

export function buildPoliteAbuseClose(lang: Language): string {
  if (lang === "hi")
    return `आपको हुई असुविधा के लिए खेद है। हम यह चैट यहीं बंद कर रहे हैं। यदि आगे सहायता चाहिए तो कृपया हमारी सपोर्ट टीम से संपर्क करें।`;
  if (lang === "ta")
    return `ஏற்பட்ட சிரமத்திற்கு வருந்துகிறோம். இந்த உரையாடலை இங்கே முடிக்கிறோம். உதவி தேவைப்பட்டால் எங்கள் ஆதரவு குழுவை தொடர்பு கொள்ளலாம்.`;
  if (lang === "hinglish")
    return `Aapko hui pareshani ke liye maafi chahte hain. Hum yeh chat yahan band kar rahe hain. Zaroorat ho toh aap hamari ops support team se contact kar sakte hain.`;
  return `I'm sorry for the frustration. I'll close this chat politely now. If you ever need help with your shipment, please reach out to our support team.`;
}

export function buildRedirectMessage(lang: Language): string {
  if (lang === "hi")
    return `मैं केवल आपके डिलीवरी ऑर्डर में मदद कर सकता हूँ। कृपया बताएं क्या आप री-अटेम्प्ट, पता अपडेट, ऑनलाइन भुगतान, या रिटर्न (RTO) चाहते हैं?`;
  if (lang === "ta")
    return `உங்கள் டெலிவரி ஆர்டருக்கு மட்டுமே நான் உதவ முடியும். மறு-முயற்சி, முகவரி மாற்றம், ஆன்லைன் கட்டணம் அல்லது திருப்பி அனுப்புதல் (RTO) வேண்டுமா?`;
  if (lang === "hinglish")
    return `Main sirf aapki delivery mein madad kar sakta hoon. Kya aap re-attempt slot, address update, online payment link, ya return (RTO) chahte hain?`;
  return `I can only assist with your shipment delivery. Would you like to schedule a re-attempt, update your address, switch to prepaid, or confirm a return (RTO)?`;
}

export function buildNoPromiseMessage(lang: Language): string {
  if (lang === "hi")
    return `क्षमा करें, मैं कोई डिस्काउंट, कूपन, फ्री डिलीवरी या पहले रिफंड का वादा नहीं कर सकता। क्या आप नया डिलीवरी स्लॉट चुनना चाहेंगे या रिटर्न (RTO) कन्फर्म करें?`;
  if (lang === "ta")
    return `மன்னிக்கவும், என்னால் தள்ளுபடி, இலவச டெலிவரி அல்லது முன்கூட்டிய பணத் திரும்புதலை உறுதியளிக்க முடியாது. மறு-முயற்சி செய்யலாமா அல்லது திருப்பி அனுப்ப (RTO) வேண்டுமா?`;
  if (lang === "hinglish")
    return `Sorry, main koi discount, free delivery, ya pehle refund promise nahi kar sakta. Kya aap re-attempt schedule karna chahenge ya return (RTO) confirm karein?`;
  return `I'm sorry, I cannot offer discounts, free delivery, or advance refunds. Would you like to schedule a re-attempt delivery or confirm a return to origin (RTO)?`;
}

export function buildInvalidPincodeMessage(
  lang: Language,
  pincode: string,
  reason: "INVALID_FORMAT" | "NOT_SERVICEABLE"
): string {
  if (reason === "NOT_SERVICEABLE") {
    if (lang === "hi")
      return `क्षमा करें, पिनकोड ${pincode} अभी हमारे डिलीवरी क्षेत्र में उपलब्ध (serviceable) नहीं है। कृपया कोई अन्य मान्य 6 अंकों का पिनकोड भेजें।`;
    if (lang === "ta")
      return `மன்னிக்கவும், பின்கோடு ${pincode} தற்போது எங்கள் டெலிவரி சேவையில் இல்லை. வேறு சரியான 6 இலக்க பின்கோடை அனுப்பவும்.`;
    if (lang === "hinglish")
      return `Sorry, pincode ${pincode} abhi serviceable nahi hai. Please koi aur valid 6-digit pincode share karein.`;
    return `Sorry, pincode ${pincode} is currently not serviceable by Dellivery. Please provide an alternate valid 6-digit pincode.`;
  }
  if (lang === "hi")
    return `पिनकोड "${pincode}" अमान्य है। भारत का पिनकोड ठीक 6 अंकों का होना चाहिए। कृपया सही 6 अंकों का पिनकोड भेजें।`;
  if (lang === "ta")
    return `பின்கோடு "${pincode}" தவறானது. சரியான 6 இலக்க இந்திய பின்கோடை அனுப்பவும்.`;
  if (lang === "hinglish")
    return `Pincode "${pincode}" valid nahi hai — pincode exactly 6 digits ka hona chahiye. Please sahi 6-digit pincode bhejein.`;
  return `The pincode "${pincode}" is invalid. Please provide a valid 6-digit Indian pincode.`;
}

export function buildInvalidDateOrSlotMessage(
  lang: Language,
  reason: "PAST_DATE" | "TOO_FAR_AHEAD" | "SUNDAY_NOT_ALLOWED" | "INVALID_FORMAT" | "UNSUPPORTED_SLOT",
  optionsLabel: string
): string {
  if (reason === "UNSUPPORTED_SLOT") {
    if (lang === "hi")
      return `यह समय स्लॉट उपलब्ध नहीं है। कृपया केवल सुबह, दोपहर या शाम चुनें।`;
    if (lang === "ta")
      return `இந்த நேரம் கிடைக்கவில்லை. காலை, மதியம் அல்லது மாலை ஆகியவற்றில் ஒன்றைத் தேர்ந்தெடுக்கவும்.`;
    if (lang === "hinglish")
      return `Yeh delivery slot available nahi hai. Please sirf morning (subah), afternoon (dopahar), ya evening (shaam) choose karein.`;
    return `That delivery slot is not supported. Please choose morning, afternoon, or evening.`;
  }
  if (reason === "SUNDAY_NOT_ALLOWED") {
    if (lang === "hi")
      return `रविवार को डिलीवरी उपलब्ध नहीं है। कृपया इनमें से कोई दिन चुनें: ${optionsLabel}।`;
    if (lang === "ta")
      return `ஞாயிற்றுக்கிழமை டெலிவரி இல்லை. கிடைக்கும் நாட்கள்: ${optionsLabel}.`;
    if (lang === "hinglish")
      return `Sunday ko delivery available nahi hoti. Please inmein se koi date choose karein: ${optionsLabel}.`;
    return `Sunday delivery is not available. Please choose one of these valid dates: ${optionsLabel}.`;
  }
  if (lang === "hi")
    return `यह तारीख मान्य नहीं है (केवल आज से अगले 3 दिन, रविवार छोड़कर)। उपलब्ध तारीखें: ${optionsLabel}।`;
  if (lang === "ta")
    return `இந்தத் தேதி தவறானது (இன்று முதல் 3 நாட்கள் வரை, ஞாயிறு தவிர). கிடைக்கும் நாட்கள்: ${optionsLabel}.`;
  if (lang === "hinglish")
    return `Yeh date valid nahi hai — hum aaj se 3 din tak (Sunday chhodkar) schedule kar sakte hain. Options: ${optionsLabel}.`;
  return `That date is outside our valid window (today to 3 days ahead, excluding Sunday). Available dates: ${optionsLabel}.`;
}

export function buildMissingAddressFieldsMessage(
  lang: Language,
  missing: Array<"line1" | "landmark" | "pincode">
): string {
  const names: Record<string, Record<Language, string>> = {
    line1: { en: "house/flat number & street address", hi: "मकान/फ्लैट नंबर और पूरा पता", hinglish: "house/flat number aur street address", ta: "வீட்டு எண் மற்றும் தெரு முகவரி" },
    landmark: { en: "nearby landmark", hi: "नज़दीकी लैंडमार्क", hinglish: "nearby landmark", ta: "அருகிலுள்ள அடையாளம் (landmark)" },
    pincode: { en: "6-digit pincode", hi: "6 अंकों का पिनकोड", hinglish: "6-digit pincode", ta: "6 இலக்க பின்கோடு" },
  };
  const list = missing.map((m) => names[m][lang]).join(", ");
  if (lang === "hi") return `पता अपडेट करने के लिए कृपया यह जानकारी भेजें: ${list}।`;
  if (lang === "ta") return `முகவரியை புதுப்பிக்க தயவுசெய்து இதை அனுப்பவும்: ${list}.`;
  if (lang === "hinglish") return `Address update ke liye please yeh details share karein: ${list}.`;
  return `To update your address, please share: ${list}.`;
}

export function buildReminderMessage(lang: Language, brand: string, awb: string): string {
  if (lang === "hi")
    return `अनुस्मारक: ${brand} का आपका ऑर्डर (${awb}) अभी भी प्रतीक्षा में है। कृपया नया समय, सही पता या ऑनलाइन भुगतान चुनने के लिए जवाब दें। (STOP लिखकर बंद करें।)`;
  if (lang === "ta")
    return `நினைவூட்டல்: உங்கள் ${brand} ஆர்டர் (${awb}) இன்னும் காத்திருக்கிறது. டெலிவரி நேரம், முகவரி அல்லது ஆன்லைன் கட்டணம் குறித்து பதிலளிக்கவும். (STOP என அனுப்பி நிறுத்தலாம்.)`;
  if (lang === "hinglish")
    return `Reminder: ${brand} ka aapka order (${awb}) abhi pending hai. Please apna preferred slot, updated address, ya prepaid option reply karein. (Reply STOP to opt out.)`;
  return `Friendly reminder: your ${brand} order (${awb}) is still awaiting your preference. Reply with a re-attempt slot, updated address, or prepaid request. (Reply STOP to opt out.)`;
}

export function buildActionAmbiguousMessage(lang: Language): string {
  if (lang === "hi")
    return `हम आपके अनुरोध की पुष्टि कूरियर सिस्टम से कर रहे हैं। कृपया कुछ क्षण प्रतीक्षा करें — डुप्लीकेट बुकिंग नहीं होगी।`;
  if (lang === "ta")
    return `உங்கள் கோரிக்கையை எங்கள் அமைப்பில் சரிபார்த்துக் கொண்டிருக்கிறோம். தயவுசெய்து சிறிது நேரம் காத்திருக்கவும்.`;
  if (lang === "hinglish")
    return `Hum aapki request TMS se verify kar rahe hain — please thoda wait karein, koi duplicate booking nahi hogi.`;
  return `We are verifying your update with the courier system right now to prevent any duplicate booking. Please hold on or check back shortly.`;
}

export function buildCancelledMessage(lang: Language): string {
  if (lang === "hi")
    return `कोई बात नहीं, मैंने यह बदलाव रद्द कर दिया है। कृपया बताएं आप आगे क्या करना चाहते हैं?`;
  if (lang === "ta")
    return `பரவாயில்லை, இதை ரத்து செய்துவிட்டேன். அடுத்து என்ன செய்ய விரும்புகிறீர்கள்?`;
  if (lang === "hinglish")
    return `Koi baat nahi, maine cancel kar diya hai. Aap kya change karna chahte hain?`;
  return `No problem, I've cancelled that action. How would you like to proceed with your delivery?`;
}
