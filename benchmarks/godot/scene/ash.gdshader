// Alpha makes a Godot material see-through, which costs it depth and order. Only
// the ash that fades into the turf pays for that.
shader_type spatial;
#define ASH
#include "ember.gdshaderinc"
