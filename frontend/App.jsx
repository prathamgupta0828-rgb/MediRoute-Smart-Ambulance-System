
import React, { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { apiRequest } from "./api";
import { useLocation } from "./useLocation";
import "./App.css";

const DEMO_USERS = [
  { label: "Admin", email: "admin@mediroute.com", icon: "▦", description: "Manage the response network" },
  { label: "Patient", email: "patient@mediroute.com", icon: "♡", description: "Request emergency assistance" },
  { label: "Driver", email: "driver@mediroute.com", icon: "🚑", description: "Manage ambulance availability" },
  { label: "Hospital", email: "hospital@mediroute.com", icon: "✚", description: "Update hospital resources" }
];
const PENDING_OFFER_TIMEOUT_MS = 120000;

function createSOSRequestId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return `MR-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getRealtimeUrl() {
  const apiUrl = import.meta.env.VITE_API_URL;
  if (apiUrl && /^https?:\/\//.test(apiUrl)) {
    return new URL(apiUrl, window.location.href).origin;
  }
  if (window.location.port === "5173") {
    return `${window.location.protocol}//${window.location.hostname}:5000`;
  }
  return window.location.origin;
}

function formatSOSCoordinates(coordinates) {
  return `Latitude ${coordinates.latitude.toFixed(5)}, Longitude ${coordinates.longitude.toFixed(5)}`;
}

function calculateDistanceKm(from, to) {
  const earthRadiusKm = 6371;
  const radians = degrees => degrees * Math.PI / 180;
  const latitudeDifference = radians(to.latitude - from.latitude);
  const longitudeDifference = radians(to.longitude - from.longitude);
  const a =
    Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(radians(from.latitude)) *
      Math.cos(radians(to.latitude)) *
      Math.sin(longitudeDifference / 2) ** 2;
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function readStoredUser() {
  try {
    const storedUser = JSON.parse(localStorage.getItem("mediroute_user") || "null");
    if (
      !storedUser ||
      typeof storedUser !== "object" ||
      !storedUser.id ||
      !storedUser.name ||
      !storedUser.role
    ) {
      return null;
    }
    return storedUser;
  } catch {
    return null;
  }
}

const LANGUAGE_TEXT = {
  English: {},
  Hindi: {
    "Overview": "अवलोकन",
    "Emergency SOS": "आपातकालीन SOS",
    "My Dashboard": "मेरा डैशबोर्ड",
    "My Profile": "मेरी प्रोफ़ाइल",
    "Hospitals": "अस्पताल",
    "Log out": "लॉग आउट",
    "Good day": "नमस्ते",
    "EMERGENCY RESPONSE NETWORK": "आपातकालीन प्रतिक्रिया नेटवर्क",
    "Every second": "हर पल",
    "matters.": "महत्वपूर्ण है।",
    "Coordinate emergency care with confidence.": "विश्वास के साथ आपातकालीन देखभाल का समन्वय करें।",
    "PATIENT SERVICES": "रोगी सेवाएँ",
    "Request emergency assistance": "आपातकालीन सहायता का अनुरोध करें",
    "READY": "तैयार",
    "Emergency type": "आपातकाल का प्रकार",
    "Your detected location": "आपका पता लगाया गया स्थान",
    "Additional details": "अतिरिक्त विवरण",
    "Describe the emergency briefly...": "आपातकाल का संक्षिप्त विवरण दें...",
    "Sending request...": "अनुरोध भेजा जा रहा है...",
    "SEND EMERGENCY SOS": "आपातकालीन SOS भेजें"
  },
  Marathi: {
    "Overview": "आढावा",
    "Emergency SOS": "तातडीचा SOS",
    "My Dashboard": "माझा डॅशबोर्ड",
    "My Profile": "माझी प्रोफाइल",
    "Hospitals": "रुग्णालये",
    "Log out": "लॉग आउट",
    "Good day": "नमस्कार",
    "EMERGENCY RESPONSE NETWORK": "तातडीची प्रतिसाद नेटवर्क",
    "Every second": "प्रत्येक क्षण",
    "matters.": "महत्त्वाचा आहे.",
    "Coordinate emergency care with confidence.": "विश्वासाने तातडीच्या उपचारांचे समन्वय करा.",
    "PATIENT SERVICES": "रुग्ण सेवा",
    "Request emergency assistance": "तातडीच्या मदतीची विनंती करा",
    "READY": "तयार",
    "Emergency type": "तातडीचा प्रकार",
    "Your detected location": "तुमचे शोधलेले स्थान",
    "Additional details": "अतिरिक्त तपशील",
    "Describe the emergency briefly...": "तातडीचे थोडक्यात वर्णन करा...",
    "Sending request...": "विनंती पाठवत आहे...",
    "SEND EMERGENCY SOS": "तातडीचा SOS पाठवा"
  },
  Gujarati: {
    "Overview": "ઝાંખી",
    "Emergency SOS": "કટોકટી SOS",
    "My Dashboard": "મારું ડેશબોર્ડ",
    "My Profile": "મારી પ્રોફાઇલ",
    "Hospitals": "હોસ્પિટલો",
    "Log out": "લૉગ આઉટ",
    "Good day": "નમસ્તે",
    "EMERGENCY RESPONSE NETWORK": "કટોકટી પ્રતિસાદ નેટવર્ક",
    "Every second": "દરેક ક્ષણ",
    "matters.": "મહત્વપૂર્ણ છે.",
    "Coordinate emergency care with confidence.": "વિશ્વાસ સાથે કટોકટી સારવારનું સંકલન કરો.",
    "PATIENT SERVICES": "રોગી સેવાઓ",
    "Request emergency assistance": "કટોકટી સહાય માટે વિનંતી કરો",
    "READY": "તયાર",
    "Emergency type": "કટોકટીનો પ્રકાર",
    "Your detected location": "તમારું શોધાયેલ સ્થાન",
    "Additional details": "વધારાની વિગતો",
    "Describe the emergency briefly...": "કટોકટીનું સંક્ષિપ્ત વર્ણન કરો...",
    "Sending request...": "વિનંતી મોકલી રહ્યા છીએ...",
    "SEND EMERGENCY SOS": "કટોકટી SOS મોકલો"
  },
  Tamil: {
    "Overview": "மேலோட்டம்",
    "Emergency SOS": "அவசர SOS",
    "My Dashboard": "என் டாஷ்போர்டு",
    "My Profile": "என் சுயவிவரம்",
    "Hospitals": "மருத்துவமனைகள்",
    "Log out": "வெளியேறு",
    "Good day": "வணக்கம்",
    "EMERGENCY RESPONSE NETWORK": "அவசர பதில் நெட்வொர்க்",
    "Every second": "ஒவ்வொரு நொடியும்",
    "matters.": "முக்கியம்.",
    "Coordinate emergency care with confidence.": "நம்பிக்கையுடன் அவசர பராமரிப்பை ஒருங்கிணைக்கவும்.",
    "PATIENT SERVICES": "நோயாளர் சேவைகள்",
    "Request emergency assistance": "அவசர உதவியை கோருங்கள்",
    "READY": "தயார்",
    "Emergency type": "அவசர வகை",
    "Your detected location": "கண்டறியப்பட்ட உங்கள் இடம்",
    "Additional details": "கூடுதல் விவரங்கள்",
    "Describe the emergency briefly...": "அவசரநிலையை சுருக்கமாக விவரிக்கவும்...",
    "Sending request...": "கோரிக்கை அனுப்பப்படுகிறது...",
    "SEND EMERGENCY SOS": "அவசர SOS அனுப்பு"
  },
  Telugu: {
    "Overview": "అవలోకనం",
    "Emergency SOS": "అత్యవసర SOS",
    "My Dashboard": "నా డాష్‌బోర్డ్",
    "My Profile": "నా ప్రొఫైల్",
    "Hospitals": "ఆసుపత్రులు",
    "Log out": "లాగ్ అవుట్",
    "Good day": "నమస్కారం",
    "EMERGENCY RESPONSE NETWORK": "అత్యవసర ప్రతిస్పందన నెట్‌వర్క్",
    "Every second": "ప్రతి క్షణం",
    "matters.": "ముఖ్యమైనది.",
    "Coordinate emergency care with confidence.": "విశ్వాసంతో అత్యవసర చికిత్సను సమన్వయ పరచండి.",
    "PATIENT SERVICES": "రోగి సేవలు",
    "Request emergency assistance": "అత్యవసర సహాయం కోసం అభ్యర్థించండి",
    "READY": "సిద్ధం",
    "Emergency type": "అత్యవసర రకం",
    "Your detected location": "కనుగొనబడిన మీ స్థానం",
    "Additional details": "అదనపు వివరాలు",
    "Describe the emergency briefly...": "అత్యవసర పరిస్థితిని సంక్షిప్తంగా వివరించండి...",
    "Sending request...": "అభ్యర్థన పంపబడుతోంది...",
    "SEND EMERGENCY SOS": "అత్యవసర SOS పంపండి"
  },
  Kannada: {
    "Overview": "ಅವಲೋಕನ",
    "Emergency SOS": "ತುರ್ತು SOS",
    "My Dashboard": "ನನ್ನ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್",
    "My Profile": "ನನ್ನ ಪ್ರೊಫೈಲ್",
    "Hospitals": "ಆಸ್ಪತ್ರಿಗಳು",
    "Log out": "ಲಾಗ್ ಔಟ್",
    "Good day": "ನಮಸ್ಕಾರ",
    "EMERGENCY RESPONSE NETWORK": "ತುರ್ತು ಪ್ರತಿಕ್ರಿಯೆ ಜಾಲ",
    "Every second": "ಪ್ರತಿ ಕ್ಷಣ",
    "matters.": "ಮುಖ್ಯ.",
    "Coordinate emergency care with confidence.": "ವಿಶ್ವಾಸದಿಂದ ತುರ್ತು ಆರೈಕೆಯನ್ನು ಸಮನ್ವಯಿಸಿ.",
    "PATIENT SERVICES": "ರೋಗಿ ಸೇವೆಗಳು",
    "Request emergency assistance": "ತುರ್ತು ಸಹಾಯಕ್ಕಾಗಿ ವಿನಂತಿಸಿ",
    "READY": "ಸಿದ್ಧ",
    "Emergency type": "ತುರ್ತು ವಿಧ",
    "Your detected location": "ಪತ್ತೆಯಾದ ನಿಮ್ಮ ಸ್ಥಳ",
    "Additional details": "ಹೆಚ್ಚುವರಿ ವಿವರಗಳು",
    "Describe the emergency briefly...": "ತುರ್ತು ಪರಿಸ್ಥಿತಿಯನ್ನು ಸಂಕ್ಷಿಪ್ತವಾಗಿ ವಿವರಿಸಿ...",
    "Sending request...": "ವಿನಂತಿ ಕಳುಹಿಸಲಾಗುತ್ತಿದೆ...",
    "SEND EMERGENCY SOS": "ತುರ್ತು SOS ಕಳುಹಿಸಿ"
  }
};

function translateText(text, language) {
  return LANGUAGE_TEXT[language]?.[text] || text;
}

function LocationDisplay({ location, title }) {
  const success = location.status === "success";
  const warning = ["denied", "unavailable", "timeout", "unsupported"].includes(location.status);
  const statusClass = success ? "success" : warning ? "warning" : "detecting";
  const coordinates = location.coordinates;

  return (
    <div className={`location-card ${statusClass}`} aria-live="polite">
      <div className="location-card-icon" aria-hidden="true">📍</div>
      <div className="location-card-content">
        <div className="location-card-heading">
          <span>{title}</span>
          <span className={`location-status ${statusClass}`}>
            <i></i>
            {location.message || "Detecting Location..."}
          </span>
        </div>
        <strong className="location-address">
          {location.address || location.displayText || location.message || "Detecting Location..."}
        </strong>
        {location.address && coordinates && (
          <small className="location-coordinates">
            {coordinates.latitude.toFixed(5)}, {coordinates.longitude.toFixed(5)}
          </small>
        )}
        {coordinates?.accuracy !== null && coordinates?.accuracy !== undefined && (
          <small className="location-accuracy">
            Accuracy: ±{Math.round(coordinates.accuracy)} m
          </small>
        )}
        {location.addressError && (
          <small className="location-address-error">{location.addressError}</small>
        )}
        <button
          className="refresh-btn location-refresh-btn"
          type="button"
          onClick={location.refresh}
          disabled={location.status === "detecting"}
        >
          ↻ Refresh Location
        </button>
      </div>
    </div>
  );
}

function App() {
  const [user, setUser] = useState(readStoredUser);
  const [selectedRole, setSelectedRole] = useState(null);
  const [authMode, setAuthMode] = useState("login");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [language, setLanguage] = useState(
    localStorage.getItem("mediroute_language") || "English"
  );
  const t = text => translateText(text, language);
  const [profile, setProfile] = useState({
    firstName: "",
    middleName: "",
    lastName: "",
    email: "",
    profilePhoto: "",
    dateOfBirth: "",
    gender: "",
    mobileNumber: "",
    bloodGroup: "",
    address: "",
    city: "",
    state: "",
    pinCode: ""
  });
  const [profileSaving, setProfileSaving] = useState(false);
  const [appointments, setAppointments] = useState([]);
  const [appointmentForm, setAppointmentForm] = useState({
    hospitalName: "",
    doctorName: "",
    date: "",
    time: "",
    reason: ""
  });
  const [bookingAppointment, setBookingAppointment] = useState(false);
  const [data, setData] = useState({
    dashboard: {},
    ambulances: [],
    hospitals: [],
    emergencies: [],
    users: []
  });
  const [emergencyType, setEmergencyType] = useState("Medical Emergency");
  const [loading, setLoading] = useState(false);
  const [sendingSOS, setSendingSOS] = useState(false);
  const [manualLocation, setManualLocation] = useState("");
  const [locationFallbackEnabled, setLocationFallbackEnabled] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [driverAvailabilityLoading, setDriverAvailabilityLoading] = useState(false);
  const [updatingAvailabilityId, setUpdatingAvailabilityId] = useState(null);
  const [message, setMessage] = useState("");
  const [driverAlert, setDriverAlert] = useState(null);
  const [patientAlert, setPatientAlert] = useState(null);
  const [sosConfirmation, setSOSConfirmation] = useState(null);
  const [respondingEmergencyId, setRespondingEmergencyId] = useState(null);
  const [driverSoundEnabled, setDriverSoundEnabled] = useState(false);
  const [activeNav, setActiveNav] = useState("Overview");
  const [userSearch, setUserSearch] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState("All");
  const audioContextRef = useRef(null);
  const sosSocketRef = useRef(null);
  const driverSoundEnabledRef = useRef(false);
  const driverAlarmIntervalRef = useRef(null);
  const knownEmergencyIdsRef = useRef(null);
  const knownPatientEmergencyStatesRef = useRef(new Map());
  const currentUserRef = useRef(user);
  const sosSubmissionInFlightRef = useRef(false);
  const patientLocation = useLocation({
    enabled: user?.role === "Patient",
    autoDetect: user?.role === "Patient"
  });
  const driverLocation = useLocation({
    enabled: user?.role === "Driver",
    autoDetect: user?.role === "Driver",
    watch: user?.role === "Driver"
  });

  useEffect(() => {
    currentUserRef.current = user;
  }, [user]);

  useEffect(() => {
    if (
      user?.role !== "Driver" ||
      !driverLocation.coordinates
    ) {
      return undefined;
    }

    let cancelled = false;
    apiRequest("/driver/location", {
      method: "POST",
      body: {
        latitude: driverLocation.coordinates.latitude,
        longitude: driverLocation.coordinates.longitude,
        locationAccuracy: driverLocation.coordinates.accuracy,
        address: driverLocation.address || driverLocation.displayText
      }
    }).catch(error => {
      if (!cancelled) {
        setMessage(`Could not save driver location: ${error.message}`);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    user?.id,
    user?.role,
    driverLocation.coordinates?.latitude,
    driverLocation.coordinates?.longitude,
    driverLocation.coordinates?.accuracy,
    driverLocation.address,
    driverLocation.displayText
  ]);

  async function authenticate(event) {
    event.preventDefault();

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setMessage("Please enter your email address.");
      return;
    }

    setEmail(normalizedEmail);

    if (authMode === "signup" && password !== confirmPassword) {
      setMessage("Passwords do not match.");
      return;
    }

    try {
      setLoading(true);
      const isSignup = authMode === "signup";
      const result = await apiRequest(isSignup ? "/signup" : "/login", {
        method: "POST",
        body: isSignup
          ? {
            name,
            email: normalizedEmail,
            password,
            role: selectedRole,
            ...(selectedRole === "Driver" ? { phone } : {})
          }
          : { email: normalizedEmail, password, role: selectedRole }
      });

      localStorage.setItem("mediroute_token", result.token);
      localStorage.setItem("mediroute_user", JSON.stringify(result.user));
      setUser(result.user);
      setActiveNav("Overview");
      setMessage(isSignup ? "Your account has been created." : "Welcome to MediRoute!");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLoading(false);
    }
  }

  async function logout() {
    if (user?.role === "Driver") {
      try {
        await apiRequest("/driver/availability", {
          method: "PATCH",
          body: { isOnline: false }
        });
      } catch (error) {
        setMessage(`Could not set driver offline before logout: ${error.message}`);
        return;
      }
    }

    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }
    driverSoundEnabledRef.current = false;
    stopDriverAlarm();
    setDriverSoundEnabled(false);
    setDriverAlert(null);
    knownEmergencyIdsRef.current = null;
    localStorage.removeItem("mediroute_token");
    localStorage.removeItem("mediroute_user");
    setActiveNav("Overview");
    setUser(null);
    setSelectedRole(null);
    setAuthMode("login");
    setEmail("");
    setName("");
    setPhone("");
    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setShowConfirmPassword(false);
    setMessage("");
    setData({
      dashboard: {},
      ambulances: [],
      hospitals: [],
      emergencies: [],
      users: []
    });
  }

  async function loadData() {
    try {
      const requests = [
        apiRequest("/dashboard"),
        apiRequest("/ambulances"),
        apiRequest("/hospitals"),
        apiRequest("/emergencies")
      ];
      if (user?.role === "Patient") {
        requests.push(apiRequest("/patient/appointments"));
      }

      if (["Admin", "Hospital"].includes(user?.role)) {
        requests.push(apiRequest("/users"));
      }

      const results = await Promise.all(requests);
      const [dashboard, ambulances, hospitals, emergencies, usersOrAppointments] = results;
      const users = ["Admin", "Hospital"].includes(user?.role) ? usersOrAppointments : [];
      const patientAppointments = user?.role === "Patient" ? usersOrAppointments : [];

      setData({
        dashboard,
        ambulances,
        hospitals,
        emergencies,
        users: ["Admin", "Hospital"].includes(user?.role) ? (users || []) : []
      });
      if (user?.role === "Patient") {
        setAppointments(patientAppointments);
      }
      return true;
    } catch (error) {
      setMessage(error.message);
      return false;
    }
  }

  async function handleRefresh() {
    setRefreshing(true);
    try {
      const succeeded = await loadData();
      if (succeeded) setMessage("Data refreshed successfully.");
    } finally {
      setRefreshing(false);
    }
  }

  async function loadPatientProfile() {
    if (user?.role !== "Patient") return;
    try {
      const result = await apiRequest("/patient/profile");
      setProfile({
        firstName: result.firstName || "",
        middleName: result.middleName || "",
        lastName: result.lastName || "",
        email: result.email || user.email || "",
        profilePhoto: result.profilePhoto || "",
        dateOfBirth: result.dateOfBirth ? result.dateOfBirth.slice(0, 10) : "",
        gender: result.gender || "",
        mobileNumber: result.mobileNumber || result.phone || "",
        bloodGroup: result.bloodGroup || "",
        address: result.address || "",
        city: result.city || "",
        state: result.state || "",
        pinCode: result.pinCode || ""
      });
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function savePatientProfile(event) {
    event.preventDefault();
    try {
      setProfileSaving(true);
      const result = await apiRequest("/patient/profile", {
        method: "PATCH",
        body: profile
      });
      setProfile({
        ...profile,
        email: result.email || profile.email
      });
      setMessage("Patient profile saved successfully.");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setProfileSaving(false);
    }
  }

  async function bookAppointment(event) {
    event.preventDefault();
    try {
      setBookingAppointment(true);
      await apiRequest("/patient/appointments", {
        method: "POST",
        body: appointmentForm
      });
      setAppointmentForm({
        hospitalName: "",
        doctorName: "",
        date: "",
        time: "",
        reason: ""
      });
      await loadData();
      setMessage("Appointment booked successfully.");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBookingAppointment(false);
    }
  }

  async function toggleDriverAvailability() {
    try {
      setDriverAvailabilityLoading(true);
      const result = await apiRequest("/driver/availability", {
        method: "PATCH",
        body: { isOnline: !user.isOnline }
      });
      if (!result.isOnline) {
        stopDriverAlarm();
        setDriverAlert(null);
      }
      const updatedUser = {
        ...user,
        isOnline: result.isOnline,
        vehicleCode: result.vehicleCode
      };
      setUser(updatedUser);
      localStorage.setItem("mediroute_user", JSON.stringify(updatedUser));
      setMessage(`You are now ${result.isOnline ? "online" : "offline"}.`);
      await loadData();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setDriverAvailabilityLoading(false);
    }
  }

  async function updateAmbulanceAvailability(item, status) {
    try {
      setUpdatingAvailabilityId(item.ambulanceId);
      await apiRequest(`/ambulances/${item.ambulanceId}`, {
        method: "PATCH",
        body: { status }
      });
      setData(current => ({
        ...current,
        ambulances: current.ambulances.map(ambulance =>
          ambulance.ambulanceId === item.ambulanceId
            ? { ...ambulance, status }
            : ambulance
        )
      }));
      if (await loadData()) {
        setMessage(`${item.driverName}'s ambulance is now ${status.toLowerCase()}.`);
      }
    } catch (error) {
      setMessage(error.message);
    } finally {
      setUpdatingAvailabilityId(null);
    }
  }

  useEffect(() => {
    if (user) loadData();
  }, [user]);

  useEffect(() => {
    if (user?.role === "Patient") loadPatientProfile();
  }, [user?.id, user?.role]);

  useEffect(() => {
    if (!user || user.role !== "Admin") return undefined;

    let cancelled = false;
    let timeoutId;
    async function refreshAdminData() {
      await loadData();
      if (!cancelled) timeoutId = setTimeout(refreshAdminData, 5000);
    }

    timeoutId = setTimeout(refreshAdminData, 5000);
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [user?.id, user?.role]);

  useEffect(() => {
    if (!user || user.role !== "Driver" || !user.isOnline) return undefined;

    let cancelled = false;
    let timeoutId;
    async function sendDriverHeartbeat() {
      try {
        const result = await apiRequest("/driver/heartbeat", { method: "POST" });
        if (cancelled || result.isOnline) return;

        const currentUser = currentUserRef.current;
        if (currentUser?.id === user.id && currentUser.isOnline) {
          const updatedUser = { ...currentUser, isOnline: false };
          currentUserRef.current = updatedUser;
          setUser(updatedUser);
          localStorage.setItem("mediroute_user", JSON.stringify(updatedUser));
          setMessage("Your driver session expired. Go online again to receive SOS requests.");
        }
      } catch (error) {
        if (!cancelled) setMessage(`Could not update driver availability: ${error.message}`);
      } finally {
        if (!cancelled) timeoutId = setTimeout(sendDriverHeartbeat, 20000);
      }
    }

    timeoutId = setTimeout(sendDriverHeartbeat, 20000);
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [user?.id, user?.role, user?.isOnline]);

  async function enableDriverAlerts() {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) {
        setMessage("Sound alerts are not supported in this browser.");
        return;
      }

      if (!audioContextRef.current) {
        audioContextRef.current = new AudioContextClass();
      }

      await audioContextRef.current.resume();
      driverSoundEnabledRef.current = true;
      setDriverSoundEnabled(true);

      if ("Notification" in window && window.Notification.permission === "default") {
        await window.Notification.requestPermission();
      }

      setMessage("SOS sound alerts are enabled for this driver session.");
      if (data.emergencies.some(item => item.driverResponse === "Pending")) {
        startDriverAlarm();
      }
    } catch (error) {
      setMessage(`Could not enable SOS alerts: ${error.message}`);
    }
  }

  function playDriverAlarm() {
    const audioContext = audioContextRef.current;
    if (!audioContext || audioContext.state !== "running") return;

    const startTime = audioContext.currentTime;
    [0, 0.28, 0.56].forEach(offset => {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const toneStart = startTime + offset;

      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(880, toneStart);
      gain.gain.setValueAtTime(0.0001, toneStart);
      gain.gain.exponentialRampToValueAtTime(0.25, toneStart + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, toneStart + 0.2);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start(toneStart);
      oscillator.stop(toneStart + 0.21);
    });
  }

  async function startDriverAlarm() {
    if (
      !audioContextRef.current ||
      driverAlarmIntervalRef.current !== null
    ) {
      return;
    }

    try {
      if (audioContextRef.current.state !== "running") {
        await audioContextRef.current.resume();
      }
    } catch (error) {
      setMessage(`Could not start SOS alarm: ${error.message}`);
      return;
    }

    if (audioContextRef.current.state !== "running") return;
    playDriverAlarm();
    driverAlarmIntervalRef.current = window.setInterval(playDriverAlarm, 1500);
  }

  function stopDriverAlarm() {
    if (driverAlarmIntervalRef.current !== null) {
      window.clearInterval(driverAlarmIntervalRef.current);
      driverAlarmIntervalRef.current = null;
    }
  }

  useEffect(() => {
    if (!user) return undefined;

    const token = localStorage.getItem("mediroute_token");
    if (!token) return undefined;

    const socket = io(getRealtimeUrl(), {
      auth: { token },
      transports: ["websocket", "polling"],
      reconnection: true
    });
    sosSocketRef.current = socket;

    socket.on("sos:new-request", ({ emergency }) => {
      if (!emergency || user.role !== "Driver") return;
      setDriverAlert({ ...emergency, newCount: 1 });
      setMessage(`New emergency SOS: ${emergency.patientName} — ${emergency.location}`);
      if (driverSoundEnabledRef.current) startDriverAlarm();
    });

    socket.on("sos:accepted", ({ emergency }) => {
      if (!emergency) return;
      if (user.role === "Patient") {
        setPatientAlert(emergency);
        setSOSConfirmation(current =>
          current?._id === emergency._id ? emergency : current
        );
        setMessage("AMBULANCE CONFIRMED! Your assigned driver details are available.");
      }
      if (user.role === "Driver") {
        stopDriverAlarm();
        setDriverAlert(null);
        setMessage(`SOS accepted. Ambulance ${emergency.ambulance?.code || ""} is assigned to you.`);
      }
      loadData();
    });

    socket.on("sos:assigned", ({ emergency }) => {
      if (!emergency || user.role !== "Patient") return;
      setPatientAlert(emergency);
      setSOSConfirmation(emergency);
      setMessage("AMBULANCE CONFIRMED!");
      loadData();
    });

    socket.on("sos:dismissed", () => {
      if (user.role === "Patient") {
        setMessage("A driver dismissed the request. We are forwarding it to the next available ambulance.");
      }
    });

    socket.on("sos:forwarded", () => {
      loadData();
    });

    socket.on("sos:no-driver-available", ({ emergency }) => {
      if (user.role !== "Patient") return;
      setSOSConfirmation(current =>
        current?._id === emergency?._id ? emergency : current
      );
      setMessage("No ambulance available right now. Please wait while we try again.");
      loadData();
    });

    socket.on("sos:status-update", ({ emergency }) => {
      if (!emergency) return;
      if (user.role === "Patient") {
        setSOSConfirmation(current =>
          current?._id === emergency._id ? emergency : current
        );
      }
      loadData();
    });

    socket.on("connect_error", error => {
      setMessage(`Realtime connection error: ${error.message}`);
    });

    return () => {
      socket.disconnect();
      if (sosSocketRef.current === socket) sosSocketRef.current = null;
    };
  }, [user?.id, user?.role]);

  useEffect(() => {
    if (!user || user.role !== "Driver") return undefined;

    let cancelled = false;
    let timeoutId;
    knownEmergencyIdsRef.current = null;

    async function checkForSOS() {
      try {
        const [availability, emergencies] = await Promise.all([
          apiRequest("/driver/availability"),
          apiRequest("/emergencies")
        ]);
        if (cancelled) return;

        const currentUser = currentUserRef.current;
        if (
          currentUser?.id === user.id &&
          (currentUser.isOnline !== availability.isOnline ||
            currentUser.vehicleCode !== availability.vehicleCode)
        ) {
          const updatedUser = {
            ...currentUser,
            isOnline: availability.isOnline,
            vehicleCode: availability.vehicleCode
          };
          currentUserRef.current = updatedUser;
          setUser(updatedUser);
          localStorage.setItem("mediroute_user", JSON.stringify(updatedUser));
        }

        const knownIds = knownEmergencyIdsRef.current;
        const pendingOffers = emergencies.filter(item => item.driverResponse === "Pending");
        const newOffers = pendingOffers.filter(item =>
          knownIds === null || !knownIds.has(item._id)
        );
        const updatedKnownIds = knownIds || new Set();
        emergencies.forEach(item => updatedKnownIds.add(item._id));
        knownEmergencyIdsRef.current = updatedKnownIds;
        setData(current => ({ ...current, emergencies }));
        setDriverAlert(current => {
          if (pendingOffers.length === 0) return null;
          const currentOffer = pendingOffers.find(item => item._id === current?._id);
          return {
            ...(currentOffer || pendingOffers[0]),
            newCount: pendingOffers.length
          };
        });

        if (newOffers.length > 0) {
          const newestSOS = newOffers[0];
          setMessage(`New emergency SOS: ${newestSOS.patientName} — ${newestSOS.location}`);

          if (driverSoundEnabledRef.current) startDriverAlarm();
          if ("Notification" in window && window.Notification.permission === "granted") {
            new window.Notification("MediRoute: Emergency SOS", {
              body: `${newestSOS.patientName} · ${newestSOS.emergencyType} · ${newestSOS.location}. Accept or reject this request.`,
              tag: newestSOS._id,
              requireInteraction: true
            });
          }
        }

        if (pendingOffers.length === 0) {
          stopDriverAlarm();
        } else if (driverSoundEnabledRef.current) {
          startDriverAlarm();
        }
      } catch (error) {
        if (!cancelled) setMessage(`Could not check new SOS requests: ${error.message}`);
      } finally {
        if (!cancelled) timeoutId = setTimeout(checkForSOS, 5000);
      }
    }

    checkForSOS();
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
      stopDriverAlarm();
      knownEmergencyIdsRef.current = null;
    };
  }, [user?.id, user?.role]);

  useEffect(() => {
    if (!user || user.role !== "Patient") return undefined;

    let cancelled = false;
    let timeoutId;

    async function checkPatientRequests() {
      try {
        const emergencies = await apiRequest("/emergencies");
        if (cancelled) return;

        const previousStates = knownPatientEmergencyStatesRef.current;
        emergencies.forEach(item => {
          const driverId = item.assignedDriver?._id || item.assignedDriver || null;
          const previous = previousStates.get(item._id);

          if (item.driverResponse === "Accepted" && previous?.response !== "Accepted") {
            setPatientAlert(item);
            setSOSConfirmation(current =>
              current?._id === item._id ? item : current
            );
            const driverName = item.assignedDriver?.name || "your assigned driver";
            const phone = item.assignedDriver?.phone || "not available";
            const vehicle = item.ambulance?.code || "not assigned";
            setMessage(
              `Your ambulance request has been accepted successfully! Your assigned driver is ${driverName}, Contact: ${phone}, Ambulance Number: ${vehicle}.`
            );
          } else if (
            previous &&
            item.driverResponse === "Pending" &&
            previous.driverId &&
            previous.driverId !== driverId
          ) {
            setMessage("A driver declined. Your SOS has been forwarded to another driver.");
          }

          previousStates.set(item._id, {
            response: item.driverResponse,
            driverId
          });
        });

        setData(current => ({ ...current, emergencies }));
      } catch (error) {
        if (!cancelled) setMessage(`Could not check SOS updates: ${error.message}`);
      } finally {
        if (!cancelled) timeoutId = setTimeout(checkPatientRequests, 4000);
      }
    }

    checkPatientRequests();
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
      knownPatientEmergencyStatesRef.current.clear();
    };
  }, [user?.id, user?.role]);

  useEffect(() => {
    if (!user || user.role !== "Patient") return undefined;

    let cancelled = false;
    let timeoutId;
    async function refreshHospitalDirectory() {
      try {
        const hospitals = await apiRequest("/hospitals");
        if (!cancelled) {
          setData(current => ({ ...current, hospitals }));
        }
      } catch (error) {
        if (!cancelled) {
          setMessage(`Could not refresh hospital and doctor availability: ${error.message}`);
        }
      } finally {
        if (!cancelled) timeoutId = setTimeout(refreshHospitalDirectory, 10000);
      }
    }

    timeoutId = setTimeout(refreshHospitalDirectory, 10000);
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [user?.id, user?.role]);

  async function sendSOS() {
    if (sosSubmissionInFlightRef.current) return;

    const activeEmergency = data.emergencies.find(item => {
      if (["Completed", "Cancelled"].includes(item.status)) return false;
      if (item.driverResponse !== "Pending") return true;
      const updatedAt = new Date(item.updatedAt).getTime();
      return !Number.isFinite(updatedAt) ||
        Date.now() - updatedAt < PENDING_OFFER_TIMEOUT_MS;
    });
    if (activeEmergency) {
      setMessage("An emergency request is already active. Please wait for its current status.");
      return;
    }

    sosSubmissionInFlightRef.current = true;
    setSendingSOS(true);
    setSOSConfirmation({ sending: true });
    setMessage("Emergency Request Sending...");

    try {
      let locationResult = null;
      try {
        locationResult = await patientLocation.refresh();
      } catch {
        locationResult = null;
      }

      const coordinates = locationResult?.coordinates || patientLocation.coordinates;
      const fallbackLocation = manualLocation.trim();
      const location = locationResult?.address ||
        patientLocation.address ||
        (coordinates ? formatSOSCoordinates(coordinates) : fallbackLocation);

      if (!coordinates && !fallbackLocation) {
        setLocationFallbackEnabled(true);
        setSOSConfirmation({ error: true, locationError: true });
        setMessage(
          patientLocation.message ||
          "Location permission is required. Enable permission or enter a pickup address."
        );
        return;
      }

      const requestId = createSOSRequestId();
      const body = {
        requestId,
        emergencyType,
        location,
        ...(coordinates
          ? {
            latitude: coordinates.latitude,
            longitude: coordinates.longitude,
            locationAccuracy: coordinates.accuracy
          }
          : {}),
        locationFallback: !coordinates
      };

      let result;
      const socket = sosSocketRef.current;
      if (socket?.connected) {
        try {
          result = await new Promise((resolve, reject) => {
            const timeoutId = window.setTimeout(
              () => reject(new Error("Realtime SOS acknowledgement timed out.")),
              10000
            );
            socket.emit("sos:create", body, response => {
              window.clearTimeout(timeoutId);
              if (response?.ok) {
                resolve(response.emergency);
              } else {
                reject(new Error(response?.message || "Could not send SOS."));
              }
            });
          });
        } catch {
          result = await apiRequest("/emergencies", {
            method: "POST",
            body
          });
        }
      } else {
        result = await apiRequest("/emergencies", {
          method: "POST",
          body
        });
      }

      if (user.role === "Patient") {
        knownPatientEmergencyStatesRef.current.set(result._id, {
          response: result.driverResponse,
          driverId: result.assignedDriver?._id || null
        });
      }

      setSOSConfirmation(result);
      setMessage(result.driverResponse === "Waiting"
        ? "No ambulance available right now. Please wait while we try again."
        : "Finding Available Ambulance...");

      await loadData();
    } catch (error) {
      setSOSConfirmation({ error: true });
      setMessage(error.message || "Unable to Send SOS. Please Try Again.");
    } finally {
      sosSubmissionInFlightRef.current = false;
      setSendingSOS(false);
    }
  }

  async function respondToEmergency(emergency, action) {
    try {
      setRespondingEmergencyId(emergency._id);
      const result = await apiRequest(`/emergencies/${emergency._id}/response`, {
        method: "PATCH",
        body: { action }
      });

      stopDriverAlarm();
      if (action === "accept") {
        setMessage(`SOS accepted. Ambulance ${result.ambulance?.code || ""} is assigned to you.`);
        setDriverAlert(null);
      } else {
        setMessage(result.forwarded
          ? "SOS rejected and forwarded to the next available driver."
          : "SOS rejected. No other driver is available right now; it is waiting for one.");
        setDriverAlert(null);
      }

      await loadData();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setRespondingEmergencyId(null);
    }
  }

  async function updateHospital(id, updates) {
    try {
      const updatedHospital = await apiRequest(`/hospitals/${id}`, {
        method: "PATCH",
        body: updates
      });
      setData(current => ({
        ...current,
        hospitals: current.hospitals.map(hospital =>
          hospital._id === id ? updatedHospital : hospital
        )
      }));
      setMessage("Hospital and doctor information updated.");
      return true;
    } catch (error) {
      setMessage(error.message);
    }
    return false;
  }

  function navigateTo(label, sectionId) {
    setActiveNav(label);
    window.requestAnimationFrame(() => {
      document.getElementById(sectionId)?.scrollIntoView({
        behavior: "smooth",
        block: "start"
      });
    });
  }

  function roleViewClass(label, baseClass = "") {
    const stateClass = activeNav === label ? "view-active" : "view-hidden";
    return [baseClass, "role-view", stateClass].filter(Boolean).join(" ");
  }

  if (!user) {
    return (
      <div className="login-screen">
        <div className="login-card">
          <div className="brand-icon">✚</div>
          <p className="eyebrow">EMERGENCY RESPONSE PLATFORM</p>
          <h1>Medi<span>Route</span></h1>
          {!selectedRole ? (
            <>
              <p className="muted">Choose your account type to continue.</p>
              <div className="role-list">
                {DEMO_USERS.map(item => (
                  <button
                    className="role-option"
                    key={item.label}
                    onClick={() => {
                      setSelectedRole(item.label);
                      setEmail(item.email);
                      setAuthMode("login");
                      setPassword("");
                      setConfirmPassword("");
                      setMessage("");
                    }}
                  >
                    <span className="role-icon">{item.icon}</span>
                    <span className="role-copy">
                      <strong>{item.label}</strong>
                      <small>{item.description}</small>
                    </span>
                    <span className="role-arrow">→</span>
                  </button>
                ))}
              </div>
              <p className="muted small">MediRoute demo account sign-in</p>
            </>
          ) : (
            <>
              <button
                className="back-btn"
                onClick={() => {
                  setSelectedRole(null);
                  setAuthMode("login");
                  setMessage("");
                }}
              >
                ← All account types
              </button>
              <p className="eyebrow">{selectedRole.toUpperCase()} PORTAL</p>
              <h2 className="login-heading">
                {authMode === "login" ? `${selectedRole} sign in` : `Create ${selectedRole.toLowerCase()} account`}
              </h2>
              <p className="muted">
                {authMode === "login"
                  ? `Sign in to your ${selectedRole.toLowerCase()} account.`
                  : `Create a new ${selectedRole.toLowerCase()} account.`}
              </p>
              <form onSubmit={authenticate}>
                {authMode === "signup" && (
                  <>
                    <label htmlFor="signup-name">Full name</label>
                    <input
                      id="signup-name"
                      type="text"
                      autoComplete="name"
                      value={name}
                      onChange={e => setName(e.target.value)}
                      minLength="2"
                      maxLength="80"
                      required
                    />
                    {selectedRole === "Driver" && (
                      <>
                        <label htmlFor="signup-phone">Phone number (shared with the patient after acceptance)</label>
                        <input
                          id="signup-phone"
                          type="tel"
                          autoComplete="tel"
                          value={phone}
                          onChange={e => setPhone(e.target.value)}
                          placeholder="+91 98765 43210"
                          minLength="10"
                          maxLength="20"
                          required
                        />
                      </>
                    )}
                  </>
                )}
                <label htmlFor="login-email">Login ID / Email</label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="name@mediroute.com"
                  required
                />
                {authMode === "login" && (
                  <p className="muted small demo-login-hint">
                    Demo login ID: <strong>{DEMO_USERS.find(item => item.label === selectedRole).email}</strong>
                  </p>
                )}
                <label htmlFor="login-password">Password</label>
                <div className="password-field">
                  <input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete={authMode === "login" ? "current-password" : "new-password"}
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    minLength="8"
                    required
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowPassword(value => !value)}
                  >
                    {showPassword ? "Hide" : "View"}
                  </button>
                </div>
                {authMode === "signup" && (
                  <>
                    <label htmlFor="confirm-password">Confirm password</label>
                    <div className="password-field">
                      <input
                        id="confirm-password"
                        type={showConfirmPassword ? "text" : "password"}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={e => setConfirmPassword(e.target.value)}
                        minLength="8"
                        required
                      />
                      <button
                        type="button"
                        className="password-toggle"
                        aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                        onClick={() => setShowConfirmPassword(value => !value)}
                      >
                        {showConfirmPassword ? "Hide" : "View"}
                      </button>
                    </div>
                  </>
                )}
                <button className="primary-btn full" type="submit" disabled={loading}>
                  {loading
                    ? (authMode === "login" ? "Signing in..." : "Creating account...")
                    : (authMode === "login" ? `Sign in as ${selectedRole} →` : "Create account →")}
                </button>
              </form>
              {selectedRole !== "Admin" && (
                <button
                  className="auth-switch"
                  onClick={() => {
                    setAuthMode(authMode === "login" ? "signup" : "login");
                    setPassword("");
                    setConfirmPassword("");
                    setMessage("");
                  }}
                >
                  {authMode === "login"
                    ? "New here? Create an account"
                    : "Already have an account? Sign in"}
                </button>
              )}
            </>
          )}
          {message && <p className="notice">{message}</p>}
        </div>
      </div>
    );
  }

  const stats = [
    ["Total Ambulances", data.dashboard.ambulances ?? 0, "🚑"],
    ["Available Units", data.dashboard.available ?? 0, "✓"],
    ["Hospitals", data.dashboard.hospitals ?? 0, "✚"],
    ["Active Emergencies", data.dashboard.emergencies ?? 0, "⚡"]
  ];
  const userRoleCounts = data.users.reduce((counts, item) => {
    counts[item.role] = (counts[item.role] || 0) + 1;
    return counts;
  }, {});
  const userFilterRoles = user.role === "Admin"
    ? ["All", "Patient", "Driver", "Hospital", "Admin"]
    : ["All", "Patient"];
  const filteredUsers = data.users.filter(item => {
    const matchesRole = userRoleFilter === "All" || item.role === userRoleFilter;
    const searchTerm = userSearch.trim().toLowerCase();
    const matchesSearch = !searchTerm ||
      [item.name, item.email, item.role].some(value =>
        value?.toLowerCase().includes(searchTerm)
      );
    return matchesRole && matchesSearch;
  });
  const activePatientEmergency = data.emergencies.find(item =>
    !["Completed", "Cancelled"].includes(item.status)
  );
  const activeSOSStatus = activePatientEmergency?.driverResponse === "Accepted"
    ? "Ambulance assigned — driver is on the way"
    : activePatientEmergency?.driverResponse === "Pending"
      ? "SOS sent — waiting for driver response"
      : activePatientEmergency
        ? "Finding an available driver"
        : "";
  const confirmationEmergency = sosConfirmation?.error ? null : sosConfirmation;
  const confirmationAccepted = confirmationEmergency?.driverResponse === "Accepted";
  const confirmationWaiting = confirmationEmergency?.driverResponse === "Waiting";
  const confirmationPending = confirmationEmergency?.driverResponse === "Pending";
  const confirmationSending = sosConfirmation?.sending === true;
  const confirmationLocationError = sosConfirmation?.locationError === true;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="logo">
          <span className="brand-icon">✚</span>
          <span>Medi<span>Route</span></span>
        </div>

        <p className="side-label">WORKSPACE</p>
        <button
          className={`nav-item ${activeNav === "Overview" ? "active" : ""}`}
          onClick={() => navigateTo("Overview", "overview")}
        >
          ▦ &nbsp; {t("Overview")}
        </button>
        {user.role === "Patient" && (
          <button
            className={`nav-item ${activeNav === "My Dashboard" ? "active" : ""}`}
            onClick={() => navigateTo("My Dashboard", "patient-dashboard")}
          >
            🗂 &nbsp; {t("My Dashboard")}
          </button>
        )}
        {user.role === "Patient" && (
          <button
            className={`nav-item ${activeNav === "Profile" ? "active" : ""}`}
            onClick={() => navigateTo("Profile", "patient-profile")}
          >
            👤 &nbsp; {t("My Profile")}
          </button>
        )}
        {user.role === "Patient" && (
          <button
            className={`nav-item ${activeNav === "Hospitals" ? "active" : ""}`}
            onClick={() => navigateTo("Hospitals", "patient-hospitals")}
          >
            ✚ &nbsp; {t("Hospitals")}
          </button>
        )}
        {["Admin", "Driver"].includes(user.role) && (
          <button
            className={`nav-item ${activeNav === "Ambulances" ? "active" : ""}`}
            onClick={() => navigateTo("Ambulances", "ambulances")}
          >
            🚑 &nbsp; Ambulances
          </button>
        )}
        {["Admin", "Hospital"].includes(user.role) && (
          <button
            className={`nav-item ${activeNav === "Hospitals" ? "active" : ""}`}
            onClick={() => navigateTo("Hospitals", "hospitals")}
          >
            ✚ &nbsp; Hospitals
          </button>
        )}
        {["Admin", "Hospital"].includes(user.role) && (
          <button
            className={`nav-item ${activeNav === "Users" ? "active" : ""}`}
            onClick={() => navigateTo("Users", "registered-users")}
          >
            👤 &nbsp; {user.role === "Admin" ? "Registered Users" : "Patient Accounts"}
          </button>
        )}
        {["Admin", "Driver", "Hospital"].includes(user.role) && (
          <button
            className={`nav-item ${activeNav === "Emergencies" ? "active" : ""}`}
            onClick={() => navigateTo("Emergencies", "emergencies")}
          >
            ⚡ &nbsp; Emergencies
          </button>
        )}

        <div className="sidebar-bottom">
          <p className="side-label">SIGNED IN AS</p>
          <strong>{user.name}</strong>
          <p className="muted">{user.role}</p>
          <button className="logout-btn" onClick={logout}>{t("Log out")} ↗</button>
        </div>
      </aside>

      <nav className="mobile-nav" aria-label="Mobile navigation">
        <button
          className={activeNav === "Overview" ? "active" : ""}
          onClick={() => navigateTo("Overview", "overview")}
        >
          ▦ {t("Overview")}
        </button>
        {user.role === "Patient" && (
          <button
            className={activeNav === "My Dashboard" ? "active" : ""}
            onClick={() => navigateTo("My Dashboard", "patient-dashboard")}
          >
            🗂 {t("My Dashboard")}
          </button>
        )}
        {user.role === "Patient" && (
          <button
            className={activeNav === "Profile" ? "active" : ""}
            onClick={() => navigateTo("Profile", "patient-profile")}
          >
            👤 {t("My Profile")}
          </button>
        )}
        {user.role === "Patient" && (
          <button
            className={activeNav === "Hospitals" ? "active" : ""}
            onClick={() => navigateTo("Hospitals", "patient-hospitals")}
          >
            ✚ {t("Hospitals")}
          </button>
        )}
        {["Admin", "Driver"].includes(user.role) && (
          <button
            className={activeNav === "Ambulances" ? "active" : ""}
            onClick={() => navigateTo("Ambulances", "ambulances")}
          >
            🚑 Ambulances
          </button>
        )}
        {["Admin", "Hospital"].includes(user.role) && (
          <button
            className={activeNav === "Hospitals" ? "active" : ""}
            onClick={() => navigateTo("Hospitals", "hospitals")}
          >
            ✚ Hospitals
          </button>
        )}
        {["Admin", "Hospital"].includes(user.role) && (
          <button
            className={activeNav === "Users" ? "active" : ""}
            onClick={() => navigateTo("Users", "registered-users")}
          >
            👤 {user.role === "Admin" ? "Users" : "Patients"}
          </button>
        )}
        {["Admin", "Driver", "Hospital"].includes(user.role) && (
          <button
            className={activeNav === "Emergencies" ? "active" : ""}
            onClick={() => navigateTo("Emergencies", "emergencies")}
          >
            ⚡ Emergencies
          </button>
        )}
        <button className="mobile-logout" onClick={logout}>{t("Log out")}</button>
      </nav>

      <main className="main-content">
        <header className="topbar">
          <div>
            <p className="eyebrow">MEDIROUTE / CONTROL CENTER</p>
            <h2>{t("Good day")}, {user.name.split(" ")[0]} 👋</h2>
          </div>
          <div className="topbar-actions">
            {user.role === "Patient" && (
              <select
                className="language-select"
                aria-label="Select language"
                value={language}
                onChange={event => {
                  setLanguage(event.target.value);
                  localStorage.setItem("mediroute_language", event.target.value);
                }}
              >
                <option>English</option>
                <option>Hindi</option>
                <option>Marathi</option>
                <option>Gujarati</option>
                <option>Tamil</option>
                <option>Telugu</option>
                <option>Kannada</option>
              </select>
            )}
            {user.role === "Driver" && (
              <>
                <div className="profile-chip vehicle-chip">
                  🚑 {user.vehicleCode || "Assigning vehicle..."}
                </div>
                <button
                  className={`driver-status-btn ${user.isOnline ? "online" : "offline"}`}
                  type="button"
                  onClick={toggleDriverAvailability}
                  disabled={driverAvailabilityLoading}
                >
                  {driverAvailabilityLoading
                    ? "Updating..."
                    : user.isOnline
                      ? "● Online · Go offline"
                      : "● Offline · Go online"}
                </button>
                <button
                  className="refresh-btn driver-alert-button"
                  type="button"
                  onClick={enableDriverAlerts}
                >
                  {driverSoundEnabled ? "🔔 SOS alarm enabled" : "🔔 Enable SOS alarm"}
                </button>
              </>
            )}
            <button
              type="button"
              className="profile-chip profile-chip-button"
              onClick={user.role === "Patient" ? () => navigateTo("Profile", "patient-profile") : undefined}
            >
              <span className="online-dot"></span>
              {user.role} Account
            </button>
          </div>
        </header>

        {user.role === "Driver" && (
          <LocationDisplay location={driverLocation} title="Your live location" />
        )}

        {user.role === "Driver" && driverAlert && (
          <section className="sos-alert" role="dialog" aria-modal="true" aria-labelledby="driver-sos-title">
            <div>
              <strong id="driver-sos-title">🚨 Emergency SOS{driverAlert.newCount > 1 ? ` (+${driverAlert.newCount - 1} more)` : ""}</strong>
              <p>
                {driverAlert.patientName} · {driverAlert.emergencyType} · {driverAlert.location}
              </p>
              <small>Request {driverAlert.requestCode}</small>
              {driverAlert.pickupCoordinates && (
                <>
                  <small className="pickup-coordinates">
                    Pickup coordinates: {driverAlert.pickupCoordinates.latitude.toFixed(5)},{" "}
                    {driverAlert.pickupCoordinates.longitude.toFixed(5)}
                    {driverAlert.pickupCoordinates.accuracy !== null &&
                      driverAlert.pickupCoordinates.accuracy !== undefined &&
                      ` · Accuracy ±${Math.round(driverAlert.pickupCoordinates.accuracy)} m`}
                  </small>
                  {driverLocation.coordinates && (
                    <small>
                      Distance from your location:{" "}
                      {calculateDistanceKm(
                        driverLocation.coordinates,
                        driverAlert.pickupCoordinates
                      ).toFixed(1)} km
                    </small>
                  )}
                  <iframe
                    className="pickup-map"
                    title={`Pickup map for ${driverAlert.patientName}`}
                    loading="lazy"
                    src={`https://www.openstreetmap.org/export/embed.html?bbox=${driverAlert.pickupCoordinates.longitude - 0.015}%2C${driverAlert.pickupCoordinates.latitude - 0.015}%2C${driverAlert.pickupCoordinates.longitude + 0.015}%2C${driverAlert.pickupCoordinates.latitude + 0.015}&layer=mapnik&marker=${driverAlert.pickupCoordinates.latitude}%2C${driverAlert.pickupCoordinates.longitude}`}
                  />
                </>
              )}
              {driverAlert.patient && (
                <small>
                  Patient: {driverAlert.patient.name || driverAlert.patientName}
                  {driverAlert.patient.phone || driverAlert.patient.mobileNumber
                    ? ` · Contact: ${driverAlert.patient.phone || driverAlert.patient.mobileNumber}`
                    : ""}
                  {driverAlert.patient.bloodGroup ? ` · Blood: ${driverAlert.patient.bloodGroup}` : ""}
                  {driverAlert.patient.address ? ` · Address: ${driverAlert.patient.address}` : ""}
                </small>
              )}
            </div>
            <div className="sos-alert-actions">
              {driverAlert.driverResponse === "Pending" && (
                <>
                  <button
                    className="accept-btn"
                    type="button"
                    disabled={respondingEmergencyId === driverAlert._id}
                    onClick={() => respondToEmergency(driverAlert, "accept")}
                  >
                    ACCEPT REQUEST
                  </button>
                  <button
                    className="reject-btn"
                    type="button"
                    disabled={respondingEmergencyId === driverAlert._id}
                    onClick={() => respondToEmergency(driverAlert, "reject")}
                  >
                    DISMISS REQUEST
                  </button>
                </>
              )}
            </div>
          </section>
        )}

        {message && (
          <div className="notice" role="status" aria-live="polite">
            {message}
            <button type="button" aria-label="Dismiss notification" onClick={() => setMessage("")}>×</button>
          </div>
        )}

        {user.role === "Patient" && patientAlert && (
          <section className="patient-alert" role="status">
            <div>
              <strong>✅ Driver accepted your emergency request</strong>
              <p>
                Ambulance {patientAlert.ambulance?.code || "assigned"} is on the way.
                {patientAlert.etaMinutes ? ` Estimated arrival: ${patientAlert.etaMinutes} minutes.` : ""}
              </p>
              <small>
                Driver: {patientAlert.assignedDriver?.name || "—"} · Email: {patientAlert.assignedDriver?.email || "—"}
                {patientAlert.assignedDriver?.phone && ` · Phone: ${patientAlert.assignedDriver.phone}`}
              </small>
            </div>
            <button type="button" onClick={() => setPatientAlert(null)}>Dismiss</button>
          </section>
        )}

        {user.role === "Patient" && sosConfirmation && (
          <div className="sos-confirmation-overlay" role="presentation">
            <section
              className="sos-confirmation-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="sos-confirmation-title"
            >
              <button
                type="button"
                className="sos-confirmation-close"
                aria-label="Close SOS confirmation"
                onClick={() => setSOSConfirmation(null)}
              >
                ×
              </button>

              {sosConfirmation.error ? (
                <>
                  <div className="sos-confirmation-error">!</div>
                  <h2 id="sos-confirmation-title">
                    {confirmationLocationError
                      ? "Location Permission Required"
                      : "Unable to Send SOS. Please Try Again."}
                  </h2>
                  <p>
                    {confirmationLocationError
                      ? "Enable location permission in your browser, or enter a pickup address below as a fallback."
                      : "The emergency request could not be sent. Check your connection and try again."}
                  </p>
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={() => setSOSConfirmation(null)}
                  >
                    Try Again
                  </button>
                </>
              ) : confirmationSending ? (
                <>
                  <div className="sos-confirmation-check waiting">!</div>
                  <h2 id="sos-confirmation-title">Emergency Request Sending...</h2>
                  <p>Finding Available Ambulance...</p>
                  <div className="sos-searching-status" role="status">
                    <span className="sos-ambulance-loader" aria-hidden="true">🚑</span>
                    <strong>Finding Available Ambulance...</strong>
                  </div>
                </>
              ) : (
                <>
                  <div className={`sos-confirmation-check ${confirmationWaiting ? "waiting" : ""}`}>
                    {confirmationWaiting ? "!" : "✓"}
                  </div>
                  <h2 id="sos-confirmation-title">
                    {confirmationWaiting
                      ? "SOS Request Received"
                      : "SOS Request Sent Successfully!"}
                  </h2>
                  <p>
                    {confirmationWaiting
                      ? "No ambulance available right now. Please wait while we try again."
                      : "Your emergency request has been received."}
                  </p>

                  <div className="sos-status-tracker" aria-label="Emergency request status">
                    <div className="sos-status-step complete">
                      <span>✓</span>
                      <strong>SOS Activated</strong>
                    </div>
                    <div className={`sos-status-step ${confirmationWaiting ? "error" : confirmationAccepted ? "complete" : "active"}`}>
                      <span>{confirmationWaiting ? "!" : confirmationAccepted ? "✓" : "..."}</span>
                      <strong>Searching for Available Driver</strong>
                    </div>
                    <div className={`sos-status-step ${confirmationAccepted ? "complete" : "pending"}`}>
                      <span>{confirmationAccepted ? "✓" : "3"}</span>
                      <strong>Driver Assigned</strong>
                    </div>
                  </div>

                  {confirmationPending && (
                    <div className="sos-searching-status" role="status">
                      <span className="sos-ambulance-loader" aria-hidden="true">🚑</span>
                      <strong>Finding an available driver...</strong>
                    </div>
                  )}

                  {confirmationAccepted && confirmationEmergency.assignedDriver && (
                    <div className="sos-assignment-card">
                      <strong className="sos-assignment-title">AMBULANCE CONFIRMED!</strong>
                      <p>
                        Your emergency request has been accepted. An ambulance has been assigned to you.
                        Your driver details are available below.
                      </p>
                      <div className="sos-assignment-grid">
                        <section>
                          <h3>Ambulance Details</h3>
                          <span>Registration: {confirmationEmergency.ambulance?.registrationNumber || confirmationEmergency.ambulance?.code || "—"}</span>
                          <span>Type / Model: {confirmationEmergency.ambulance?.type || confirmationEmergency.ambulance?.model || "—"}</span>
                          <span>Identification: {confirmationEmergency.ambulance?.identificationNumber || confirmationEmergency.ambulance?.code || "—"}</span>
                        </section>
                        <section>
                          <h3>Driver Details</h3>
                          {confirmationEmergency.assignedDriver.profilePhoto && (
                            <img
                              className="sos-driver-photo"
                              src={confirmationEmergency.assignedDriver.profilePhoto}
                              alt={`${confirmationEmergency.assignedDriver.name} profile`}
                            />
                          )}
                          <span>Name: {confirmationEmergency.assignedDriver.name || "—"}</span>
                          <span>Phone: {confirmationEmergency.assignedDriver.phone || "—"}</span>
                          <span>Driver ID: {confirmationEmergency.assignedDriver._id || "—"}</span>
                        </section>
                        <section>
                          <h3>Emergency Details</h3>
                          <span>Patient: {confirmationEmergency.patientName || "—"}</span>
                          <span>Contact: {confirmationEmergency.patientPhone || confirmationEmergency.patient?.phone || confirmationEmergency.patient?.mobileNumber || "—"}</span>
                          <span>Pickup: {confirmationEmergency.location || "—"}</span>
                          <span>Request ID: {confirmationEmergency.requestId || confirmationEmergency.requestCode || "—"}</span>
                          <span>Accepted: {confirmationEmergency.acceptedAt ? new Date(confirmationEmergency.acceptedAt).toLocaleString() : "—"}</span>
                          <span>Status: {confirmationEmergency.requestStatus || confirmationEmergency.status || "ASSIGNED"}</span>
                        </section>
                      </div>
                      {confirmationEmergency.assignedDriver.phone && (
                        <a
                          className="primary-btn sos-call-driver"
                          href={`tel:${confirmationEmergency.assignedDriver.phone}`}
                        >
                          CALL DRIVER
                        </a>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    className="primary-btn"
                    onClick={() => setSOSConfirmation(null)}
                  >
                    {confirmationAccepted ? "Done" : "Close"}
                  </button>
                </>
              )}
            </section>
          </div>
        )}

        <section className={roleViewClass("Overview", "welcome-banner")} id="overview">
          <div>
            <p className="eyebrow light">{t("EMERGENCY RESPONSE NETWORK")}</p>
            <h1>{t("Every second")}<br />{t("matters.")}</h1>
            <p>{t("Coordinate emergency care with confidence.")}</p>
          </div>
          <div className="banner-symbol">✚</div>
        </section>

        {user.role === "Patient" && (
          <section className={roleViewClass("Overview", "panel sos-panel")} id="patient-services">
            <div className="section-heading">
              <div>
                <p className="eyebrow">{t("PATIENT SERVICES")}</p>
                <h2>{t("Request emergency assistance")}</h2>
              </div>
              <span className="live-label">● {t("READY")}</span>
            </div>

            <div className="form-grid">
              <div>
                <label>{t("Emergency type")}</label>
                <select value={emergencyType}
                  onChange={e => setEmergencyType(e.target.value)}>
                  <option>Medical Emergency</option>
                  <option>Road Accident</option>
                  <option>Cardiac Emergency</option>
                  <option>Fire Injury</option>
                  <option>Other Emergency</option>
                </select>
              </div>
              <LocationDisplay location={patientLocation} title={t("Your detected location")} />
            </div>

            {(locationFallbackEnabled ||
              ["denied", "unavailable", "unsupported"].includes(patientLocation.status)) && (
              <div className="location-fallback">
                <label htmlFor="pickup-address-fallback">Pickup address fallback</label>
                <input
                  id="pickup-address-fallback"
                  type="text"
                  value={manualLocation}
                  onChange={event => setManualLocation(event.target.value)}
                  placeholder="Enter the complete pickup address"
                />
                <small>
                  Location permission was not available. Enter an address to continue without GPS coordinates.
                </small>
              </div>
            )}

            <div className="emergency-sos-control">
              <div className="emergency-sos-button-shell">
                <button
                  className="emergency-sos-button"
                  type="button"
                  onClick={sendSOS}
                  disabled={sendingSOS}
                  aria-busy={sendingSOS}
                  aria-label={sendingSOS ? "Sending emergency request" : "Send emergency SOS"}
                >
                  <span className="emergency-sos-icon" aria-hidden="true">
                    {sendingSOS ? (
                      <span className="emergency-sos-spinner"></span>
                    ) : (
                      <svg className="emergency-sos-bell" viewBox="0 0 64 64">
                        <path d="M32 8a7 7 0 0 0-7 7v2.2C17.8 19.1 13 25.5 13 33v8.4l-5.2 7.1A3.2 3.2 0 0 0 10.4 53h43.2a3.2 3.2 0 0 0 2.6-4.5L51 41.4V33c0-7.5-4.8-13.9-12-15.8V15a7 7 0 0 0-7-7Zm0 52a9 9 0 0 0 8.7-7H23.3A9 9 0 0 0 32 60Z" />
                      </svg>
                    )}
                  </span>
                  <span className="emergency-sos-text">
                    {sendingSOS ? "Sending SOS..." : "SOS"}
                  </span>
                </button>
              </div>
              <strong className="emergency-sos-caption">
                {activePatientEmergency ? activeSOSStatus : t("Click in Emergency")}
              </strong>
            </div>
          </section>
        )}

        <section className={roleViewClass("Overview", "stats-grid")}>
          {stats.map(([label, value, icon]) => (
            <div className="stat-card" key={label}>
              <div className="stat-icon">{icon}</div>
              <p>{label}</p>
              <h2>{value}</h2>
            </div>
          ))}
        </section>

        {user.role === "Patient" && (
          <section className={roleViewClass("My Dashboard", "panel")} id="patient-dashboard">
            <div className="section-heading">
              <div>
                <p className="eyebrow">PATIENT DASHBOARD</p>
                <h2>Appointments & medical records</h2>
              </div>
              <span className="live-label">● MY CARE</span>
            </div>

            <div className="patient-dashboard-grid">
              <form className="appointment-card" onSubmit={bookAppointment}>
                <h3>Book an appointment</h3>
                <label>Hospital</label>
                <select
                  value={appointmentForm.hospitalName}
                  onChange={event => setAppointmentForm({ ...appointmentForm, hospitalName: event.target.value })}
                  required
                >
                  <option value="">Select hospital</option>
                  {data.hospitals.map(hospital => (
                    <option key={hospital._id} value={hospital.name}>{hospital.name}</option>
                  ))}
                </select>
                <div className="form-grid">
                  <div>
                    <label>Doctor (optional)</label>
                    <input
                      value={appointmentForm.doctorName}
                      onChange={event => setAppointmentForm({ ...appointmentForm, doctorName: event.target.value })}
                      placeholder="Doctor name"
                    />
                  </div>
                  <div>
                    <label>Date</label>
                    <input
                      type="date"
                      value={appointmentForm.date}
                      onChange={event => setAppointmentForm({ ...appointmentForm, date: event.target.value })}
                      min={new Date().toISOString().slice(0, 10)}
                      required
                    />
                  </div>
                </div>
                <div className="form-grid">
                  <div>
                    <label>Time</label>
                    <input
                      type="time"
                      value={appointmentForm.time}
                      onChange={event => setAppointmentForm({ ...appointmentForm, time: event.target.value })}
                      required
                    />
                  </div>
                  <div>
                    <label>Reason</label>
                    <input
                      value={appointmentForm.reason}
                      onChange={event => setAppointmentForm({ ...appointmentForm, reason: event.target.value })}
                      placeholder="Consultation reason"
                      required
                    />
                  </div>
                </div>
                <button className="primary-btn full" type="submit" disabled={bookingAppointment}>
                  {bookingAppointment ? "Booking..." : "Book appointment"}
                </button>
              </form>

              <div className="patient-record-card">
                <h3>My appointments</h3>
                {appointments.length === 0 ? (
                  <p className="muted small">No appointments booked yet.</p>
                ) : appointments.map(item => (
                  <article className="record-row" key={item._id}>
                    <strong>{item.hospitalName}</strong>
                    <span>{item.doctorName || "General consultation"} · {item.date} at {item.time}</span>
                    <small>{item.reason}</small>
                  </article>
                ))}
              </div>

              <div className="patient-record-card">
                <h3>My records</h3>
                {data.emergencies.length === 0 ? (
                  <p className="muted small">No medical service records yet.</p>
                ) : data.emergencies.map(item => (
                  <article className="record-row" key={item._id}>
                    <strong>{item.requestCode} · {item.emergencyType}</strong>
                    <span>{item.location}</span>
                    <small>Status: {item.status || "Requested"} · {item.driverResponse || "Waiting"}</small>
                  </article>
                ))}
              </div>
            </div>
          </section>
        )}

        {["Admin", "Hospital"].includes(user.role) && (
          <section className={roleViewClass("Users", "panel")} id="registered-users">
            <div className="section-heading">
              <div>
                <p className="eyebrow">DATABASE DIRECTORY</p>
                <h2>{user.role === "Admin" ? "Registered users" : "Registered patient accounts"}</h2>
              </div>
              <div className="user-directory-actions">
                <input
                  className="user-search"
                  type="search"
                  aria-label="Search registered users"
                  placeholder="Search name, email or role"
                  value={userSearch}
                  onChange={event => setUserSearch(event.target.value)}
                />
                <button
                  className="refresh-btn"
                  type="button"
                  onClick={handleRefresh}
                  disabled={refreshing}
                >
                  {refreshing ? "Refreshing..." : "↻ Refresh"}
                </button>
              </div>
            </div>

            <div className="user-role-filters" aria-label="Filter users by role">
              {userFilterRoles.map(role => (
                <button
                  className={`user-role-filter ${userRoleFilter === role ? "active" : ""}`}
                  key={role}
                  type="button"
                  aria-pressed={userRoleFilter === role}
                  onClick={() => setUserRoleFilter(role)}
                >
                  {role === "All" ? "All users" : role}
                  <span>{role === "All" ? data.users.length : userRoleCounts[role] || 0}</span>
                </button>
              ))}
              <span className="user-result-count">
                Showing {filteredUsers.length} of {data.users.length}
              </span>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    {user.role === "Admin" && <th>Role</th>}
                    <th>Registered on</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map(item => (
                    <tr key={item._id}>
                      <td><strong>{item.name}</strong></td>
                      <td>{item.email}</td>
                      {user.role === "Admin" && <td>{item.role}</td>}
                      <td>{item.createdAt ? new Date(item.createdAt).toLocaleString() : "Existing account"}</td>
                    </tr>
                  ))}
                  {filteredUsers.length === 0 && (
                    <tr>
                      <td colSpan={user.role === "Admin" ? 4 : 3}>
                        {data.users.length === 0 ? "No registered accounts found." : "No users match your search."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {user.role === "Patient" && (
          <section className={roleViewClass("Overview", "panel")} id="patient-requests">
            <div className="section-heading">
              <div>
                <p className="eyebrow">LIVE SOS UPDATES</p>
                <h2>My emergency requests</h2>
              </div>
              <button className="refresh-btn" type="button" onClick={handleRefresh} disabled={refreshing}>
                {refreshing ? "Refreshing..." : "↻ Refresh"}
              </button>
            </div>

            {data.emergencies.map(item => (
              <article className="patient-request-card" key={item._id}>
                <div className="patient-request-heading">
                  <div>
                    <strong>{item.requestCode} · {item.emergencyType}</strong>
                    <p>{item.location}</p>
                  </div>
                  <span className={`status ${item.driverResponse === "Accepted" ? "available" : "pending"}`}>
                    {item.driverResponse === "Accepted"
                      ? "Driver accepted"
                      : item.driverResponse === "Pending"
                        ? "Waiting for driver"
                        : "Finding an available driver"}
                  </span>
                </div>
                {item.driverResponse === "Accepted" && (
                  <div className="patient-driver-details">
                    <span><strong>Ambulance:</strong> {item.ambulance?.code || "Assigned"}</span>
                    <span><strong>Driver:</strong> {item.assignedDriver?.name || "—"}</span>
                    <span><strong>Contact:</strong> {item.assignedDriver?.email || "—"}</span>
                    {item.assignedDriver?.phone && (
                      <span><strong>Phone:</strong> {item.assignedDriver.phone}</span>
                    )}
                    {item.etaMinutes && <span><strong>ETA:</strong> {item.etaMinutes} minutes</span>}
                  </div>
                )}
                {item.driverResponse === "Pending" && item.assignedDriver?.name && (
                  <p className="muted small">
                    Request sent to {item.assignedDriver.name}; waiting for their response.
                  </p>
                )}
              </article>
            ))}
            {data.emergencies.length === 0 && (
              <p className="muted small">You have not sent any SOS requests yet.</p>
            )}
          </section>
        )}

        {user.role === "Patient" && (
          <section className={roleViewClass("Hospitals", "panel")} id="patient-hospitals">
            <div className="section-heading">
              <div>
                <p className="eyebrow">HEALTHCARE NETWORK</p>
                <h2>Hospitals & doctor availability</h2>
              </div>
            </div>
            <div className="hospital-grid">
              {data.hospitals.map(hospital => (
                <HospitalCard
                  key={hospital._id}
                  hospital={hospital}
                  canEdit={false}
                />
              ))}
            </div>
            {data.hospitals.length === 0 && (
              <p className="muted small">Hospital information is not available yet.</p>
            )}
          </section>
        )}

        {(user.role === "Admin" || user.role === "Driver") && (
          <section className={roleViewClass("Ambulances", "panel")} id="ambulances">
            <div className="section-heading">
              <div>
                <p className="eyebrow">FLEET MANAGEMENT</p>
                <h2>Ambulance availability</h2>
              </div>
              <button className="refresh-btn" type="button" onClick={handleRefresh} disabled={refreshing}>
                {refreshing ? "Refreshing..." : "↻ Refresh"}
              </button>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Vehicle</th><th>Driver</th><th>Availability</th><th>Connection</th></tr>
                </thead>
                <tbody>
                  {data.ambulances.map(item => (
                    <tr key={item.driverId}>
                      <td><strong>{item.code || "—"}</strong></td>
                      <td>{item.driverName}</td>
                      <td>
                        {user.role === "Admin" && item.ambulanceId ? (
                            <select
                              aria-label={`${item.driverName} ambulance availability`}
                              value={item.status}
                              disabled={
                                updatingAvailabilityId === item.ambulanceId ||
                                (item.hasActiveEmergency && item.status === "Busy")
                              }
                              onChange={event => updateAmbulanceAvailability(item, event.target.value)}
                            >
                              <option value="Available">Available</option>
                              <option value="Busy">Busy</option>
                              <option value="Offline">Offline</option>
                            </select>
                          ) : (
                            <span className={`status ${item.status.toLowerCase()}`}>
                              {item.status === "Unassigned" ? "No vehicle assigned" : item.status}
                            </span>
                          )}
                      </td>
                      <td>
                        {item.ambulanceId
                          ? (item.isOnline ? "Online" : "Offline")
                          : "No vehicle assigned"}
                      </td>
                    </tr>
                  ))}
                  {data.ambulances.length === 0 && (
                    <tr>
                      <td colSpan="4">No registered drivers found.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {(user.role === "Admin" || user.role === "Hospital") && (
          <section className={roleViewClass("Hospitals", "panel")} id="hospitals">
            <div className="section-heading">
              <div>
                <p className="eyebrow">HEALTHCARE NETWORK</p>
                <h2>Hospitals & doctor schedules</h2>
              </div>
              <button className="refresh-btn" type="button" onClick={handleRefresh} disabled={refreshing}>
                {refreshing ? "Refreshing..." : "↻ Refresh"}
              </button>
            </div>

            <div className="hospital-grid">
              {data.hospitals.map(hospital => (
                <HospitalCard
                  key={hospital._id}
                  hospital={hospital}
                  onSave={updateHospital}
                  canEdit
                />
              ))}
            </div>
          </section>
        )}

        {user.role !== "Patient" && (
        <section className={roleViewClass("Emergencies", "panel")} id="emergencies">
          <div className="section-heading">
            <div>
              <p className="eyebrow">NEW SOS INBOX</p>
              <h2>Emergency SOS requests</h2>
            </div>
            <button className="refresh-btn" type="button" onClick={handleRefresh} disabled={refreshing}>
              {refreshing ? "Refreshing..." : "↻ Refresh"}
            </button>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Request ID</th>
                  <th>Patient</th>
                  <th>Emergency</th>
                  <th>Location</th>
                  {user.role === "Admin" && <th>Details</th>}
                  {user.role === "Admin" && <th>Requested at</th>}
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.emergencies.map(item => (
                  <React.Fragment key={item._id}>
                  <tr>
                    <td><strong>{item.requestCode}</strong></td>
                    <td>
                      <strong>{item.patient?.name || item.patientName}</strong>
                      {user.role === "Admin" && (
                        <small className="patient-email">
                          {item.patient?.email || item.patientEmail || "Email unavailable"}
                        </small>
                      )}
                    </td>
                    <td>{item.emergencyType}</td>
                    <td>
                      <span>{item.location}</span>
                      {item.pickupCoordinates && (
                        <small className="pickup-coordinates">
                          {item.pickupCoordinates.latitude.toFixed(5)},{" "}
                          {item.pickupCoordinates.longitude.toFixed(5)}
                          {item.pickupCoordinates.accuracy !== null &&
                            item.pickupCoordinates.accuracy !== undefined &&
                            ` · ±${Math.round(item.pickupCoordinates.accuracy)} m`}
                        </small>
                      )}
                    </td>
                    {user.role === "Admin" && (
                      <>
                        <td className="emergency-details">
                          {item.details || "No additional details"}
                        </td>
                        <td>{item.createdAt ? new Date(item.createdAt).toLocaleString() : "—"}</td>
                      </>
                    )}
                    <td><span className="status pending">{item.status}</span></td>
                  </tr>
                  </React.Fragment>
                ))}
                {data.emergencies.length === 0 && (
                  <tr><td colSpan={user.role === "Admin" ? 7 : 5}>No emergency requests yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
        )}

        {user.role === "Patient" && (
          <section className={roleViewClass("Profile", "panel")} id="patient-profile">
            {(() => {
              const requiredProfileFields = [
                profile.firstName, profile.lastName, profile.email, profile.dateOfBirth,
                profile.gender, profile.mobileNumber, profile.bloodGroup, profile.address,
                profile.city, profile.state, profile.pinCode
              ];
              const completedFields = requiredProfileFields.filter(Boolean).length;
              const completion = Math.round((completedFields / requiredProfileFields.length) * 100);
              return (
                <>
                  <div className="section-heading">
                    <div>
                      <p className="eyebrow">PATIENT ACCOUNT</p>
                      <h2>My Profile</h2>
                    </div>
                    <span className="profile-completion">{completion}% complete</span>
                  </div>
                  <div className="completion-bar" aria-label={`Profile ${completion}% complete`}>
                    <span style={{ width: `${completion}%` }}></span>
                  </div>
                  {completion < 100 && (
                    <p className="profile-hint">Please complete your profile to continue using MediRoute smoothly.</p>
                  )}
                  <form onSubmit={savePatientProfile}>
                    <div className="profile-layout">
                      <div className="photo-column">
                        <div className="profile-photo">
                          {profile.profilePhoto
                            ? <img src={profile.profilePhoto} alt="Patient profile" />
                            : <span>{profile.firstName?.[0] || user.name?.[0] || "P"}</span>}
                        </div>
                        <label htmlFor="profile-photo">Profile photo</label>
                        <input
                          id="profile-photo"
                          type="file"
                          accept="image/*"
                          onChange={event => {
                            const file = event.target.files?.[0];
                            if (!file) return;
                            const reader = new FileReader();
                            reader.onload = () => setProfile({ ...profile, profilePhoto: reader.result });
                            reader.readAsDataURL(file);
                          }}
                        />
                      </div>
                      <div className="profile-fields">
                        <div className="form-grid">
                          <div><label>First Name</label><input value={profile.firstName} onChange={e => setProfile({ ...profile, firstName: e.target.value })} required /></div>
                          <div><label>Middle Name</label><input value={profile.middleName} onChange={e => setProfile({ ...profile, middleName: e.target.value })} /></div>
                        </div>
                        <div className="form-grid">
                          <div><label>Last Name</label><input value={profile.lastName} onChange={e => setProfile({ ...profile, lastName: e.target.value })} required /></div>
                          <div><label>Email</label><input type="email" value={profile.email} onChange={e => setProfile({ ...profile, email: e.target.value })} required /></div>
                        </div>
                        <div className="form-grid">
                          <div><label>Date of Birth</label><input type="date" value={profile.dateOfBirth} onChange={e => setProfile({ ...profile, dateOfBirth: e.target.value })} required /></div>
                          <div>
                            <label>Gender</label>
                            <select value={profile.gender} onChange={e => setProfile({ ...profile, gender: e.target.value })} required>
                              <option value="">Select gender</option>
                              <option>Female</option>
                              <option>Male</option>
                              <option>Other</option>
                              <option>Prefer not to say</option>
                            </select>
                          </div>
                        </div>
                        <div className="form-grid">
                          <div><label>Mobile Number</label><input type="tel" value={profile.mobileNumber} onChange={e => setProfile({ ...profile, mobileNumber: e.target.value })} required /></div>
                          <div>
                            <label>Blood Group</label>
                            <select value={profile.bloodGroup} onChange={e => setProfile({ ...profile, bloodGroup: e.target.value })} required>
                              <option value="">Select blood group</option>
                              {["A+","A-","B+","B-","AB+","AB-","O+","O-"].map(group => <option key={group}>{group}</option>)}
                            </select>
                          </div>
                        </div>
                        <label>Address</label>
                        <textarea value={profile.address} onChange={e => setProfile({ ...profile, address: e.target.value })} required />
                        <div className="form-grid three-columns">
                          <div><label>City</label><input value={profile.city} onChange={e => setProfile({ ...profile, city: e.target.value })} required /></div>
                          <div><label>State</label><input value={profile.state} onChange={e => setProfile({ ...profile, state: e.target.value })} required /></div>
                          <div><label>PIN Code</label><input value={profile.pinCode} onChange={e => setProfile({ ...profile, pinCode: e.target.value })} pattern="[0-9]{6}" required /></div>
                        </div>
                        <button className="primary-btn profile-save" type="submit" disabled={profileSaving}>
                          {profileSaving ? "Saving..." : "Save profile"}
                        </button>
                      </div>
                    </div>
                  </form>
                  <button className="profile-logout" type="button" onClick={logout}>Log out</button>
                </>
              );
            })()}
          </section>
        )}

        <footer>MediRoute © 2026 · Semester 1 Prototype</footer>
      </main>
    </div>
  );
}

function HospitalCard({ hospital, onSave, canEdit }) {
  const [resources, setResources] = useState(hospital.resources || {});
  const [doctors, setDoctors] = useState(() =>
    (hospital.doctors || []).map(doctor => ({
      ...doctor,
      days: Array.isArray(doctor.days) ? doctor.days.join(", ") : ""
    }))
  );
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (dirty) return;
    setResources(hospital.resources || {});
    setDoctors((hospital.doctors || []).map(doctor => ({
      ...doctor,
      days: Array.isArray(doctor.days) ? doctor.days.join(", ") : ""
    })));
  }, [hospital, dirty]);

  function changeResource(field, value) {
    setDirty(true);
    setResources(current => ({ ...current, [field]: value }));
  }

  function changeDoctor(index, field, value) {
    setDirty(true);
    setDoctors(current => current.map((doctor, doctorIndex) =>
      doctorIndex === index ? { ...doctor, [field]: value } : doctor
    ));
  }

  function addDoctor() {
    setDirty(true);
    setDoctors(current => [...current, {
      name: "",
      specialty: "",
      isAvailable: true,
      days: "Mon, Tue, Wed, Thu, Fri",
      startTime: "09:00",
      endTime: "17:00"
    }]);
  }

  function removeDoctor(index) {
    setDirty(true);
    setDoctors(current => current.filter((_, doctorIndex) => doctorIndex !== index));
  }

  async function saveHospital() {
    const updatedDoctors = doctors.map(doctor => ({
      name: doctor.name,
      specialty: doctor.specialty,
      isAvailable: doctor.isAvailable,
      days: doctor.days.split(",").map(day => day.trim()).filter(Boolean),
      startTime: doctor.startTime,
      endTime: doctor.endTime
    }));
    if (await onSave(hospital._id, { ...resources, doctors: updatedDoctors })) {
      setDirty(false);
    }
  }

  return (
    <div className="hospital-card">
      <div className="hospital-heading">
        <span className="hospital-icon">✚</span>
        <div>
          <h3>{hospital.name}</h3>
          <p>{hospital.address}</p>
        </div>
      </div>

      <div className={canEdit ? "resource-grid" : "resource-summary"}>
        {[
          ["generalBeds", "General Beds"],
          ["icuBeds", "ICU Beds"],
          ["ventilators", "Ventilators"],
          ["bloodUnits", "Blood Units"]
        ].map(([field, label]) => (
          canEdit ? (
            <label key={field}>
              {label}
              <input type="number" min="0"
                value={resources[field] ?? 0}
                onChange={event => changeResource(field, event.target.value)} />
            </label>
          ) : (
            <span key={field}><strong>{label}:</strong> {hospital.resources?.[field] ?? 0}</span>
          )
        ))}
      </div>

      <div className="doctor-roster">
        <div className="doctor-roster-heading">
          <strong>Doctors & hours</strong>
          {canEdit && (
            <button type="button" className="refresh-btn" onClick={addDoctor}>
              + Add doctor
            </button>
          )}
        </div>
        {doctors.map((doctor, index) => (
          canEdit ? (
            <div className="doctor-editor" key={doctor._id || index}>
              <div className="doctor-fields">
                <label>
                  Doctor name
                  <input value={doctor.name}
                    maxLength="80"
                    onChange={event => changeDoctor(index, "name", event.target.value)}
                    placeholder="Doctor name" />
                </label>
                <label>
                  Specialty
                  <input value={doctor.specialty}
                    maxLength="80"
                    onChange={event => changeDoctor(index, "specialty", event.target.value)}
                    placeholder="e.g. Cardiology" />
                </label>
                <label>
                  Available days (Mon, Tue, ...)
                  <input value={doctor.days}
                    onChange={event => changeDoctor(index, "days", event.target.value)}
                    placeholder="Mon, Tue, Wed" />
                </label>
                <label>
                  Availability
                  <select value={doctor.isAvailable ? "true" : "false"}
                    onChange={event => changeDoctor(index, "isAvailable", event.target.value === "true")}>
                    <option value="true">Available</option>
                    <option value="false">Unavailable</option>
                  </select>
                </label>
                <label>
                  From
                  <input type="time" value={doctor.startTime}
                    onChange={event => changeDoctor(index, "startTime", event.target.value)} />
                </label>
                <label>
                  Until
                  <input type="time" value={doctor.endTime}
                    onChange={event => changeDoctor(index, "endTime", event.target.value)} />
                </label>
              </div>
              <button type="button" className="remove-doctor-btn" onClick={() => removeDoctor(index)}>
                Remove doctor
              </button>
            </div>
          ) : (
            <article className="doctor-public-card" key={doctor._id || index}>
              <div className="doctor-public-heading">
                <strong>{doctor.name}</strong>
                <span className={`status ${doctor.isAvailable ? "available" : "offline"}`}>
                  {doctor.isAvailable ? "Available" : "Unavailable"}
                </span>
              </div>
              <p>{doctor.specialty}</p>
              <small>
                {(Array.isArray(doctor.days) ? doctor.days : []).join(", ")} · {doctor.startTime}–{doctor.endTime}
              </small>
            </article>
          )
        ))}
        {doctors.length === 0 && (
          <p className="muted small">No doctor availability has been added yet.</p>
        )}
      </div>

      {canEdit && (
        <button className="primary-btn full" onClick={saveHospital}>
          Save hospital & doctor info
        </button>
      )}
    </div>
  );
}

export default App;
