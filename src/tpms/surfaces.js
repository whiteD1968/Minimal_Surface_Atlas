export const SURFACES = {
  gyroid: {
    label: "Gyroid",
    equation: "sin(x)cos(y) + sin(y)cos(z) + sin(z)cos(x) = t",
    notes: {
      design: "Balanced porosity and continuous channels for climate-responsive skins.",
      structural: "Good isotropic load distribution; shell behavior emerges at moderate thickness.",
      fabrication: "Suitable for 3D printing, cast lattices, and panelized CNC workflows."
    }
  },
  schwarzG: {
    label: "Schwarz G",
    equation: "cos(x) + cos(y) + cos(z) + sin(x)sin(y)sin(z) = t",
    notes: {
      design: "Complex channel topology with highly articulated void structure.",
      structural: "Branching topology can reduce stress concentrations in graded blocks.",
      fabrication: "Best for additive or voxelized manufacturing pipelines."
    }
  },
  schwarzP: {
    label: "Schwarz P",
    equation: "cos(x) + cos(y) + cos(z) = t",
    notes: {
      design: "Orthogonal minimal partition useful in modular wall systems.",
      structural: "Regular topology supports repetitive tectonic detailing.",
      fabrication: "Efficient for tiled unit production and mold reuse."
    }
  },
  schwarzD: {
    label: "Schwarz D",
    equation: "sin(x)sin(y)sin(z) + sin(x)cos(y)cos(z) + cos(x)sin(y)cos(z) + cos(x)cos(y)sin(z) = t",
    notes: {
      design: "Diamond-like partitioning for cellular envelope and infill strategies.",
      structural: "Continuous connectivity supports distributed compression pathways.",
      fabrication: "Useful in foam, printed concrete, and sintered ceramics research."
    }
  },
  neovius: {
    label: "Neovius",
    equation: "3(cos(x)+cos(y)+cos(z)) + 4cos(x)cos(y)cos(z) = t",
    notes: {
      design: "Dense nodal network with rich local enclosure opportunities.",
      structural: "Higher nodal density can improve acoustic diffusion walls.",
      fabrication: "Works well for thickened shell prints and cast block families."
    }
  },
  scherk1: {
    label: "Scherk Surface 1",
    equation: "sin(z) - sinh(x)sinh(y) = t",
    notes: {
      design: "Directional saddle structure for anisotropic wall morphologies.",
      structural: "Strongly directional behavior; tune orientation to loading.",
      fabrication: "Useful for research mockups and sectioned panel studies."
    }
  },
  scherk2: {
    label: "Scherk Surface 2",
    equation: "cos(z) - cosh(x) + cosh(y) = t",
    notes: {
      design: "Asymmetric saddle family for directional airflow studies.",
      structural: "Potential for stiffness gradients across wall depth.",
      fabrication: "Requires careful cropping due to rapid growth regions."
    }
  },
  iwp: {
    label: "Schoen I-WP",
    equation: "2(cos(x)cos(y)+cos(y)cos(z)+cos(z)cos(x)) - (cos(2x)+cos(2y)+cos(2z)) = t",
    notes: {
      design: "Hybrid pore families suited to multifunctional envelope systems.",
      structural: "Supports high stiffness-to-weight lattice strategies.",
      fabrication: "Good candidate for gradient porosity prototyping."
    }
  },
  fischerKochS: {
    label: "Fischer-Koch S",
    equation: "cos(2x)sin(y)cos(z) + cos(2y)sin(z)cos(x) + cos(2z)sin(x)cos(y) = t",
    notes: {
      design: "Expressive anisotropic channeling for patterned facade studies.",
      structural: "Complex curvature can localize stiffness in selected directions.",
      fabrication: "Most practical with additive workflows and adaptive slicing."
    }
  },
  lidinoid: {
    label: "Lidinoid",
    equation: "sin(2x)cos(y)sin(z) + sin(2y)cos(z)sin(x) + sin(2z)cos(x)sin(y) - cos(2x)cos(2y) - cos(2y)cos(2z) - cos(2z)cos(2x) = t",
    notes: {
      design: "Rich labyrinthine morphology for acoustic and light diffusion components.",
      structural: "Interwoven curvature supports robust shell-like action when thickened.",
      fabrication: "Best approached as modular blocks with registered joinery."
    }
  },
  batwing: {
    label: "Batwing Approximation",
    equation: "sin(x)cos(y) + sin(y)cos(z) - 0.5cos(x+z) = t",
    warning: "Batwing is an implicit approximation; accurate Batwing construction typically needs boundary curves, relaxation, or imported reference geometry.",
    notes: {
      design: "Visually batwing-like cell useful for exploratory pattern studies.",
      structural: "Approximation only; verify mechanics with refined geometry before fabrication.",
      fabrication: "Use as concept geometry, not a final fabrication surface without refinement."
    }
  }
};

export const SURFACE_ORDER = ["gyroid", "schwarzG", "schwarzP", "schwarzD", "neovius", "scherk1", "scherk2", "iwp", "fischerKochS", "lidinoid", "batwing"];
