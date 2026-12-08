
import React, { useEffect, useRef, useState } from "react";
import { apiRequest } from "./api";
import "./App.css";

const DEMO_USERS = [
  { label: "Admin", email: "admin@mediroute.com", icon: "▦", description: "Manage the response network" },
  { label: "Patient", email: "patient@mediroute.com", icon: "♡", description: "Request emergency assistance" },
  { label: "Driver", email: "driver@mediroute.com", icon: "🚑", description: "Manage ambulance availability" },
  { label: "Hospital", email: "hospital@mediroute.com", icon: "✚", description: "Update hospital resources" }
];

function App() {
  const [user, setUser] = useState(
    JSON.parse(localStorage.getItem("mediroute_user") || "null")
  );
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
  const [location, setLocation] = useState("");
  const [details, setDetails] = useState("");
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [driverAvailabilityLoading, setDriverAvailabilityLoading] = useState(false);
  const [updatingAvailabilityId, setUpdatingAvailabilityId] = useState(null);
  const [message, setMessage] = useState("");
  const [driverAlert, setDriverAlert] = useState(null);
  const [patientAlert, setPatientAlert] = useState(null);
  const [respondingEmergencyId, setRespondingEmergencyId] = useState(null);
  const [editingEmergencyId, setEditingEmergencyId] = useState(null);
  const [emergencyEdit, setEmergencyEdit] = useState({
    emergencyType: "",
    location: "",
    details: "",
    assignedDriverId: ""
  });
  const [savingEmergencyEdit, setSavingEmergencyEdit] = useState(false);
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

  useEffect(() => {
    currentUserRef.current = user;
  }, [user]);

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
      if (!window.AudioContext) {
        setMessage("Sound alerts are not supported in this browser.");
        return;
      }

      if (!audioContextRef.current) {
        audioContextRef.current = new window.AudioContext();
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

  function startDriverAlarm() {
    if (
      !audioContextRef.current ||
      audioContextRef.current.state !== "running" ||
      driverAlarmIntervalRef.current !== null
    ) {
      return;
    }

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

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const websocketHost = import.meta.env.VITE_API_URL
      ? new URL(import.meta.env.VITE_API_URL, window.location.href).host
      : window.location.port === "5173"
        ? `${window.location.hostname}:5000`
        : window.location.host;
    const socket = new WebSocket(`${protocol}//${websocketHost}/ws?token=${encodeURIComponent(token)}`);
    sosSocketRef.current = socket;

    socket.onmessage = event => {
      try {
        const update = JSON.parse(event.data);
        const emergency = update.emergency;

        if (update.type === "sos_offer" && emergency && user.role === "Driver") {
          setDriverAlert({ ...emergency, newCount: 1 });
          setMessage(`New emergency SOS: ${emergency.patientName} — ${emergency.location}`);
          if (driverSoundEnabledRef.current) startDriverAlarm();
        } else if (update.type === "sos_accepted" && emergency) {
          if (user.role === "Patient") {
            const driverName = emergency.assignedDriver?.name || "your assigned driver";
            const phone = emergency.assignedDriver?.phone || "not available";
            const vehicle = emergency.ambulance?.code || "not assigned";
            setPatientAlert(emergency);
            setMessage(
              `Your ambulance request has been accepted successfully! Your assigned driver is ${driverName}, Contact: ${phone}, Ambulance Number: ${vehicle}.`
            );
          }
          if (user.role === "Driver") {
            stopDriverAlarm();
            setDriverAlert(null);
            setMessage(`SOS accepted. Ambulance ${emergency.ambulance?.code || ""} is assigned to you.`);
          }
          loadData();
        } else if (update.type === "sos_forwarded") {
          loadData();
        }
      } catch {
        // Ignore malformed realtime messages.
      }
    };

    socket.onclose = () => {
      if (sosSocketRef.current === socket) sosSocketRef.current = null;
    };

    return () => {
      socket.close();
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
    try {
      if (!location.trim()) {
        setMessage("Please enter your location.");
        return;
      }

      setLoading(true);

      const result = await apiRequest("/emergencies", {
        method: "POST",
        body: {
          emergencyType,
          details,
          location
        }
      });

      if (user.role === "Patient") {
        knownPatientEmergencyStatesRef.current.set(result._id, {
          response: result.driverResponse,
          driverId: result.assignedDriver?._id || null
        });
      }

      setMessage(result.driverResponse === "Pending"
        ? `SOS ${result.requestCode} sent to ${result.assignedDriver?.name || "a driver"} for acceptance.`
        : `SOS ${result.requestCode} created. Waiting for an available driver.`);

      setDetails("");
      await loadData();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLoading(false);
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

  async function updateEmergency(id, status) {
    try {
      await apiRequest(`/emergencies/${id}`, {
        method: "PATCH",
        body: { status }
      });
      setMessage("Emergency status updated.");
      await loadData();
    } catch (error) {
      setMessage(error.message);
    }
  }

  function startEmergencyEdit(item) {
    setEditingEmergencyId(item._id);
    setEmergencyEdit({
      emergencyType: item.emergencyType || "Medical Emergency",
      location: item.location || "",
      details: item.details || "",
      assignedDriverId: item.assignedDriver?._id || ""
    });
  }

  function cancelEmergencyEdit() {
    setEditingEmergencyId(null);
    setEmergencyEdit({
      emergencyType: "",
      location: "",
      details: "",
      assignedDriverId: ""
    });
  }

  async function saveEmergencyEdit(id) {
    try {
      setSavingEmergencyEdit(true);
      await apiRequest(`/emergencies/${id}/admin-edit`, {
        method: "PATCH",
        body: emergencyEdit
      });
      cancelEmergencyEdit();
      setMessage("Emergency request updated and driver assignment sent.");
      await loadData();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setSavingEmergencyEdit(false);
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
    document.getElementById(sectionId)?.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });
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
          ▦ &nbsp; Overview
        </button>
        {user.role === "Patient" && (
          <button
            className={`nav-item ${activeNav === "Emergency SOS" ? "active" : ""}`}
            onClick={() => navigateTo("Emergency SOS", "patient-services")}
          >
            ⚡ &nbsp; Emergency SOS
          </button>
        )}
        {user.role === "Patient" && (
          <button
            className={`nav-item ${activeNav === "My Dashboard" ? "active" : ""}`}
            onClick={() => navigateTo("My Dashboard", "patient-dashboard")}
          >
            🗂 &nbsp; My Dashboard
          </button>
        )}
        {user.role === "Patient" && (
          <button
            className={`nav-item ${activeNav === "Profile" ? "active" : ""}`}
            onClick={() => navigateTo("Profile", "patient-profile")}
          >
            👤 &nbsp; My Profile
          </button>
        )}
        {user.role === "Patient" && (
          <button
            className={`nav-item ${activeNav === "Hospitals" ? "active" : ""}`}
            onClick={() => navigateTo("Hospitals", "patient-hospitals")}
          >
            ✚ &nbsp; Hospitals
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
          <button className="logout-btn" onClick={logout}>Log out ↗</button>
        </div>
      </aside>

      <nav className="mobile-nav" aria-label="Mobile navigation">
        <button
          className={activeNav === "Overview" ? "active" : ""}
          onClick={() => navigateTo("Overview", "overview")}
        >
          ▦ Overview
        </button>
        {user.role === "Patient" && (
          <button
            className={activeNav === "Emergency SOS" ? "active" : ""}
            onClick={() => navigateTo("Emergency SOS", "patient-services")}
          >
            ⚡ Emergency SOS
          </button>
        )}
        {user.role === "Patient" && (
          <button
            className={activeNav === "My Dashboard" ? "active" : ""}
            onClick={() => navigateTo("My Dashboard", "patient-dashboard")}
          >
            🗂 Dashboard
          </button>
        )}
        {user.role === "Patient" && (
          <button
            className={activeNav === "Profile" ? "active" : ""}
            onClick={() => navigateTo("Profile", "patient-profile")}
          >
            👤 Profile
          </button>
        )}
        {user.role === "Patient" && (
          <button
            className={activeNav === "Hospitals" ? "active" : ""}
            onClick={() => navigateTo("Hospitals", "patient-hospitals")}
          >
            ✚ Hospitals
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
        <button className="mobile-logout" onClick={logout}>Log out</button>
      </nav>

      <main className="main-content">
        <header className="topbar">
          <div>
            <p className="eyebrow">MEDIROUTE / CONTROL CENTER</p>
            <h2>Good day, {user.name.split(" ")[0]} 👋</h2>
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

        {user.role === "Driver" && driverAlert && (
          <section className="sos-alert" role="alert">
            <div>
              <strong>🚨 Emergency SOS{driverAlert.newCount > 1 ? ` (+${driverAlert.newCount - 1} more)` : ""}</strong>
              <p>
                {driverAlert.patientName} · {driverAlert.emergencyType} · {driverAlert.location}
              </p>
              <small>Request {driverAlert.requestCode}</small>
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
                    Accept
                  </button>
                  <button
                    className="reject-btn"
                    type="button"
                    disabled={respondingEmergencyId === driverAlert._id}
                    onClick={() => respondToEmergency(driverAlert, "reject")}
                  >
                    Dismiss
                  </button>
                </>
              )}
            </div>
          </section>
        )}

        {message && (
          <div className="notice">
            {message}
            <button onClick={() => setMessage("")}>×</button>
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

        <section className="welcome-banner" id="overview">
          <div>
            <p className="eyebrow light">EMERGENCY RESPONSE NETWORK</p>
            <h1>Every second<br />matters.</h1>
            <p>Coordinate emergency care with confidence.</p>
          </div>
          <div className="banner-symbol">✚</div>
        </section>

        <section className="stats-grid">
          {stats.map(([label, value, icon]) => (
            <div className="stat-card" key={label}>
              <div className="stat-icon">{icon}</div>
              <p>{label}</p>
              <h2>{value}</h2>
            </div>
          ))}
        </section>

        {user.role === "Patient" && (
          <section className="panel" id="patient-dashboard">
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
          <section className="panel" id="registered-users">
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
          <section className="panel sos-panel" id="patient-services">
            <div className="section-heading">
              <div>
                <p className="eyebrow">PATIENT SERVICES</p>
                <h2>Request emergency assistance</h2>
              </div>
              <span className="live-label">● READY</span>
            </div>

            <div className="form-grid">
              <div>
                <label>Emergency type</label>
                <select value={emergencyType}
                  onChange={e => setEmergencyType(e.target.value)}>
                  <option>Medical Emergency</option>
                  <option>Road Accident</option>
                  <option>Cardiac Emergency</option>
                  <option>Fire Injury</option>
                  <option>Other Emergency</option>
                </select>
              </div>
              <div>
                <label>Your location (demo)</label>
                <input value={location}
                  onChange={e => setLocation(e.target.value)}
                  placeholder="Enter area / landmark" />
              </div>
            </div>

            <label>Additional details</label>
            <textarea value={details}
              onChange={e => setDetails(e.target.value)}
              placeholder="Describe the emergency briefly..." />

            <button className="sos-btn" onClick={sendSOS} disabled={loading}>
              {loading ? "Sending request..." : "⚡ SEND EMERGENCY SOS"}
            </button>
            <p className="muted small">
              Demo only. This prototype does not contact real emergency services.
            </p>
          </section>
        )}

        {user.role === "Patient" && (
          <section className="panel" id="patient-requests">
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
          <section className="panel" id="patient-hospitals">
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
          <section className="panel" id="ambulances">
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
                        {user.role === "Admin" &&
                          item.ambulanceId &&
                          ["Available", "Offline"].includes(item.status) ? (
                            <select
                              aria-label={`${item.driverName} ambulance availability`}
                              value={item.status}
                              disabled={updatingAvailabilityId === item.ambulanceId}
                              onChange={event => updateAmbulanceAvailability(item, event.target.value)}
                            >
                              <option value="Available">Available</option>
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
          <section className="panel" id="hospitals">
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
        <section className="panel" id="emergencies">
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
                  <th>Action</th>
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
                    <td>{item.location}</td>
                    {user.role === "Admin" && (
                      <>
                        <td className="emergency-details">
                          {item.details || "No additional details"}
                        </td>
                        <td>{item.createdAt ? new Date(item.createdAt).toLocaleString() : "—"}</td>
                      </>
                    )}
                    <td><span className="status pending">{item.status}</span></td>
                    <td>
                      {user.role === "Admin" && !["Completed", "Cancelled", "Ambulance Assigned", "En Route", "At Hospital"].includes(item.status) && (
                        <button
                          className="refresh-btn emergency-edit-btn"
                          type="button"
                          onClick={() => startEmergencyEdit(item)}
                        >
                          Edit / Assign
                        </button>
                      )}
                      {user.role === "Driver" && item.driverResponse === "Pending" && (
                        <div className="response-actions">
                          <button
                            className="accept-btn"
                            type="button"
                            disabled={respondingEmergencyId === item._id}
                            onClick={() => respondToEmergency(item, "accept")}
                          >
                            Accept
                          </button>
                          <button
                            className="reject-btn"
                            type="button"
                            disabled={respondingEmergencyId === item._id}
                            onClick={() => respondToEmergency(item, "reject")}
                          >
                            Dismiss
                          </button>
                        </div>
                      )}
                      {(["Driver", "Admin", "Hospital"].includes(user.role) &&
                        item.driverResponse === "Accepted") && (
                        <select value={item.status}
                          onChange={e => updateEmergency(item._id, e.target.value)}>
                          <option>Ambulance Assigned</option>
                          <option>En Route</option>
                          <option>At Hospital</option>
                          <option>Completed</option>
                          <option>Cancelled</option>
                        </select>
                      )}
                      {["Admin", "Hospital"].includes(user.role) &&
                        item.driverResponse === "Pending" && "Waiting for driver acceptance"}
                      {item.ambulance?.code || (item.driverResponse === "Pending" ? "Awaiting acceptance" : "Unassigned")}
                      {["Admin", "Hospital"].includes(user.role) && item.assignedDriver?.name && (
                        <small className="patient-email">Driver: {item.assignedDriver.name}</small>
                      )}
                    </td>
                  </tr>
                  {user.role === "Admin" && editingEmergencyId === item._id && (
                    <tr className="emergency-edit-row">
                      <td colSpan="8">
                        <div className="emergency-edit-grid">
                          <label>
                            Emergency type
                            <select
                              value={emergencyEdit.emergencyType}
                              onChange={event => setEmergencyEdit(current => ({
                                ...current,
                                emergencyType: event.target.value
                              }))}
                            >
                              <option>Medical Emergency</option>
                              <option>Accident Emergency</option>
                              <option>Cardiac Emergency</option>
                              <option>Other Emergency</option>
                            </select>
                          </label>
                          <label>
                            Location
                            <input
                              value={emergencyEdit.location}
                              onChange={event => setEmergencyEdit(current => ({
                                ...current,
                                location: event.target.value
                              }))}
                            />
                          </label>
                          <label>
                            Details
                            <input
                              value={emergencyEdit.details}
                              onChange={event => setEmergencyEdit(current => ({
                                ...current,
                                details: event.target.value
                              }))}
                            />
                          </label>
                          <label>
                            Assign available driver
                            <select
                              value={emergencyEdit.assignedDriverId}
                              onChange={event => setEmergencyEdit(current => ({
                                ...current,
                                assignedDriverId: event.target.value
                              }))}
                            >
                              <option value="">Keep / find available driver</option>
                              {data.ambulances
                                .filter(driver => driver.isOnline && driver.status === "Available")
                                .map(driver => (
                                  <option key={driver.driverId} value={driver.driverId}>
                                    {driver.driverName} - {driver.code || "No vehicle"}
                                  </option>
                                ))}
                            </select>
                          </label>
                          <div className="emergency-edit-actions">
                            <button
                              className="accept-btn"
                              type="button"
                              disabled={savingEmergencyEdit || !emergencyEdit.location.trim()}
                              onClick={() => saveEmergencyEdit(item._id)}
                            >
                              {savingEmergencyEdit ? "Saving..." : "Save & Assign"}
                            </button>
                            <button
                              className="reject-btn"
                              type="button"
                              onClick={cancelEmergencyEdit}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                  </React.Fragment>
                ))}
                {data.emergencies.length === 0 && (
                  <tr><td colSpan={user.role === "Admin" ? 8 : 6}>No emergency requests yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
        )}

        {user.role === "Patient" && (
          <section className="panel" id="patient-profile">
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
