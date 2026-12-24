// Checked-against: ultra_remote.mjs (the remote door: it reads this list; the list used to sit inside it, and is on its own here so
// ultra-run.mjs can ask "is this game on it?" before it loads anything else). 24 Dec 2026.
// THE REMOTE DOOR'S LIST: the only apps that may use window.ultraRemote. An entry is the console's own id for the app, then:
//   name      what the question on the console calls it
//   versions  the sha256 of each reviewed copy's UNPACKED FOLDER (packHash in ultra_remote.mjs: the game's own files, in path
//             order). A copy that is not listed gets no door. The website's check holds a second value for the same version,
//             the sha256 of its zip: the two are written side by side in the review record.
//             The id alone is never enough: the copy must also have come as our signed Store package (ultra_remote.mjs rule 1).
//   device    the ONLY ports the app may use towards a device that is itself the network (a drone or camera car on its own
//             Wi-Fi is the gateway of that Wi-Fi), and towards the clients of the console's own hotspot. An allowed list:
//             every other port there is shut. For UDP video the port is the one the console listens on for that device.
//             Nothing here opens a home router: see the rules in ultra_remote.mjs.
// A version or a port is added only after the app has been read.
// Universal Remote's ports (24 Dec 2026, on this condition: beside each port stands the driver that uses
// it, the kind of device and which way it goes; a port with no driver in the reviewed version comes out). The drivers are in
// the app's remote/drones/. "out" is a packet from the console to that port on the device; "video in" is the console's own
// port that the device sends its picture to (the door's video() listens there and takes that device's packets only).
// A port an app only listens on with udp() needs no entry: the device is heard there once the app was let through to it.
//   UDP  8889  out       drone-tello.mjs      Tello drone: text commands ("command", "rc a b c d", "takeoff", "land")
//   UDP 11111  video in  drone-tello.mjs      Tello drone: its H.264 picture
//   UDP  8800  out       drone-wifi-uav.mjs   toy drone (WiFi UAV): sticks, and the request for each picture
//   UDP  8801  out       drone-wifi-uav.mjs   toy drone (WiFi UAV), the "uav" kind: the same on its second port
//   UDP  7099  out       drone-cooingdv.mjs   toy drone (KY UFO): sticks and the keep-alive
//   UDP  2228  out       drone-jieli.mjs      toy drone (KY FPV): sticks and the keep-alive
//   UDP  6666  video in  drone-jieli.mjs      toy drone (KY FPV): its JPEG picture over RTP
//   UDP 23458  out       drone-x69.mjs        toy drone (X69): sticks
//   UDP 23459  out       drone-x69.mjs        toy drone (X69): open and close the picture
//   UDP  8080  out       drone-s2x.mjs        toy drone (S2x): sticks and the request for the picture;
//                        drone-wifi-cam.mjs   toy drone (WiFi CAM): start and stop the picture
//   UDP  8090  out       drone-wifi-cam.mjs   toy drone (WiFi CAM): sticks
//   TCP  7070  out       drone-cooingdv.mjs   toy drone (KY UFO): its picture by RTSP, through the door's relay, nothing else
//   TCP   554  out       drone-x69.mjs        toy drone (X69): its picture by RTSP, through the door's relay, nothing else
// TV Remote has none: a television is never the network itself.
// Read on 24 Dec 2026: 1.0.0 of both.
export const APPS = Object.freeze({
  'universal-remote': Object.freeze({name: 'Universal Remote', versions: Object.freeze(['e056ed9df75ef591e384d10f1a3089c793f4a34b1f069b3624850b07356e26a5']), device: Object.freeze({udp: Object.freeze([8889, 11111, 8800, 8801, 7099, 2228, 6666, 23458, 23459, 8080, 8090]), tcp: Object.freeze([7070, 554])})}),
  'tv-remote': Object.freeze({name: 'TV Remote', versions: Object.freeze(['8f0c30df6409f144b56956fdb3e935b2bd47462e585f8867f3d03a33bc34f950']), device: Object.freeze({udp: Object.freeze([]), tcp: Object.freeze([])})}),
});
