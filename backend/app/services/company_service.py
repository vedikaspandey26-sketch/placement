"""Company requirement knowledge base stored in SQLAlchemy + ChromaDB."""

import json
import logging
from typing import Any

from sqlalchemy.orm import Session

from app.db import models, schemas
from app.db.chroma_client import get_company_collection

logger = logging.getLogger(__name__)

CHUNK_SIZE = 900
CHUNK_OVERLAP = 120

SEED_COMPANIES: list[dict[str, Any]] = [
    {
        "name": "Amazon",
        "role": "Software Development Engineer (SDE)",
        "description": (
            "Amazon SDE interns and new graduates work on customer-obsessed, high-scale distributed services. "
            "The role involves designing resilient APIs, owning services end-to-end, writing production-quality code, "
            "and operating with a strong ownership and delivery mindset. Candidates are evaluated on the Amazon "
            "Leadership Principles, especially Customer Obsession, Ownership, Bias for Action, and Deliver Results."
        ),
        "requirements": {
            "core_skills": [
                "Data Structures & Algorithms",
                "System Design",
                "Object-Oriented Design",
                "Java or Python or C++",
                "REST APIs",
                "Distributed Systems",
                "SQL & Databases",
                "AWS Cloud Fundamentals",
            ],
            "minimum_bar": "Strong coding in one compiled or interpreted language, solid complexity analysis, and hands-on projects or internships.",
            "nice_to_have": ["Docker", "Unit Testing", "CI/CD", "Dynamic Programming", "Concurrency"],
        },
        "interview_pattern": {
            "rounds": [
                "Online assessment: 2 coding problems (arrays, graphs, dynamic programming) in 90 minutes",
                "Technical round 1: 2 coding problems with complexity discussion and edge cases",
                "Technical round 2: system design + object-oriented design for a scalable service",
                "Leadership Principles behavioral round with STAR-format stories",
            ],
            "focus": ["Problem-solving depth", "Scalability trade-offs", "Ownership and customer focus"],
        },
    },
    {
        "name": "Google",
        "role": "Software Engineer (SWE)",
        "description": (
            "Google SWE roles emphasize algorithmic rigor, clean code, and large-scale system design. New graduates "
            "collaborate across teams to build reliable, performant products used globally. Interviewers look for "
            "clear communication, test-driven thinking, optimization from brute force to optimal solutions, and "
            "evidence of sustained technical curiosity through projects, open source, or competitive programming."
        ),
        "requirements": {
            "core_skills": [
                "Data Structures & Algorithms",
                "Graphs & Dynamic Programming",
                "System Design",
                "C++ or Java or Python",
                "CS Fundamentals",
                "Operating Systems",
                "Testing & Debugging",
            ],
            "minimum_bar": "Consistent ability to solve medium-to-hard algorithmic problems and reason precisely about correctness and complexity.",
            "nice_to_have": ["Competitive Programming", "Distributed Systems", "Machine Learning", "Go"],
        },
        "interview_pattern": {
            "rounds": [
                "Technical screen: 1-2 algorithmic coding problems in 45 minutes",
                "Technical rounds: coding + generalist system design and architecture",
                "Googleyness & Leadership behavioral interview",
                "Team match / hiring committee review",
            ],
            "focus": ["Algorithm optimization", "Correctness proofs & edge cases", "Structured system design"],
        },
    },
    {
        "name": "Microsoft",
        "role": "Software Engineer",
        "description": (
            "Microsoft hires campus engineers for cloud, productivity, and platform teams. The role values "
            "collaboration, growth mindset, code quality, and practical design of maintainable services. Candidates "
            "work with C#, Java, Python, or C++ and are expected to reason about data modeling, API design, "
            "reliability, and customer impact while communicating clearly with teammates."
        ),
        "requirements": {
            "core_skills": [
                "Data Structures & Algorithms",
                "Object-Oriented Design",
                "System Design",
                "C++ or C# or Java or Python",
                "Databases & SQL",
                "REST API Design",
                "Git & Collaboration",
            ],
            "minimum_bar": "Solid coding fundamentals, clear design reasoning, and demonstrable project or internship impact.",
            "nice_to_have": ["Azure", "TypeScript", "Testing", "Agile Development", "Cloud Services"],
        },
        "interview_pattern": {
            "rounds": [
                "Online coding assessment with algorithmic and debugging tasks",
                "Technical phone screen: coding + data structures discussion",
                "Virtual onsite: 2 coding rounds, 1 system design round, 1 behavioral round",
                "Behavioral focus on collaboration, customer empathy, and growth mindset",
            ],
            "focus": ["Clean maintainable code", "Design trade-offs", "Collaboration and communication"],
        },
    },
    {
        "name": "TCS",
        "role": "Graduate Trainee / Assistant System Engineer",
        "description": (
            "TCS campus hiring evaluates quantitative aptitude, reasoning, and foundational programming and "
            "computer science knowledge. Trainees work on enterprise applications, cloud migration, and client "
            "delivery projects across industries, with emphasis on disciplined learning, teamwork, and communication."
        ),
        "requirements": {
            "core_skills": [
                "Quantitative Aptitude & Reasoning",
                "Programming Fundamentals",
                "Data Structures & Algorithms",
                "CS Fundamentals",
                "DBMS & SQL",
                "Operating Systems & Networks",
                "Communication",
            ],
            "minimum_bar": "Consistent academic record, basic coding ability, and strong aptitude and communication skills.",
            "nice_to_have": ["Java", "Python", "Web Technologies", "Agile", "Cloud Basics"],
        },
        "interview_pattern": {
            "rounds": [
                "Online aptitude test: quantitative, logical reasoning, and verbal ability",
                "Technical interview: programming basics, data structures, DBMS, OS, and networking",
                "Managerial / HR interview: communication, adaptability, and career goals",
            ],
            "focus": ["Aptitude speed and accuracy", "Core CS concepts", "Communication and teamwork"],
        },
    },
    {
        "name": "Infosys",
        "role": "Systems Engineer / Infosys Specialist Developer",
        "description": (
            "Infosys campus roles focus on software engineering fundamentals, digital transformation projects, "
            "and client-facing delivery. New hires work with Java, Python, web stacks, and cloud platforms while "
            "following structured engineering practices. Selection emphasizes aptitude, foundational coding, "
            "problem-solving, and clear communication."
        ),
        "requirements": {
            "core_skills": [
                "Quantitative Aptitude & Reasoning",
                "Programming Fundamentals",
                "Data Structures & Algorithms",
                "CS Fundamentals",
                "DBMS & SQL",
                "Web Technologies",
                "Communication",
            ],
            "minimum_bar": "Good academic standing, foundational programming and database concepts, and clear verbal communication.",
            "nice_to_have": ["Java", "JavaScript", "React", "Python", "Cloud Fundamentals"],
        },
        "interview_pattern": {
            "rounds": [
                "Online assessment: aptitude, reasoning, and basic programming",
                "Technical interview: coding basics, SQL, OS/DBMS, and object-oriented concepts",
                "HR interview: communication, teamwork, and willingness to learn",
            ],
            "focus": ["Foundational CS knowledge", "Practical coding", "Communication and learning agility"],
        },
    },
    {
        "name": "Flipkart",
        "role": "Software Development Engineer",
        "description": (
            "Flipkart software engineers build large-scale commerce, logistics, and seller-platform products. "
            "Early-career engineers contribute to backend services and customer-facing systems, with an emphasis "
            "on dependable execution, measurable customer impact, and collaboration across product and engineering."
        ),
        "requirements": {
            "core_skills": [
                "Data Structures & Algorithms",
                "Java or Kotlin or C++",
                "Object-Oriented Design",
                "REST APIs",
                "SQL & NoSQL Databases",
                "Distributed Systems Fundamentals",
            ],
            "minimum_bar": "Strong problem-solving fundamentals, clear complexity analysis, and practical software projects or internship experience.",
            "nice_to_have": ["Spring Boot", "Kafka", "Redis", "Microservices", "Cloud Platforms"],
        },
        "interview_pattern": {
            "rounds": [
                "Online assessment or coding screen covering data structures and algorithms",
                "Technical coding rounds with emphasis on correctness, optimization, and edge cases",
                "Object-oriented design or service-design discussion, depending on team and level",
                "Managerial and behavioral discussion about ownership, collaboration, and customer impact",
            ],
            "focus": ["Algorithmic problem solving", "Practical design trade-offs", "Execution and customer impact"],
        },
    },
    {
        "name": "Adobe",
        "role": "Software Development Engineer",
        "description": (
            "Adobe engineers develop creative, document, and digital-experience products used by individuals and "
            "enterprises. New graduates work on product features, cloud services, or developer tools and are expected "
            "to write maintainable code, understand user needs, and collaborate through the software lifecycle."
        ),
        "requirements": {
            "core_skills": [
                "Data Structures & Algorithms",
                "C++ or Java or Python",
                "Object-Oriented Programming",
                "Computer Science Fundamentals",
                "Software Testing",
                "Problem Solving",
            ],
            "minimum_bar": "Confident coding fundamentals, sound reasoning about data structures, and evidence of building or improving software.",
            "nice_to_have": ["JavaScript", "Cloud Services", "Machine Learning", "UI Engineering", "Open Source"],
        },
        "interview_pattern": {
            "rounds": [
                "Online coding assessment or recruiter technical screen",
                "Technical interviews covering coding, data structures, and project decisions",
                "Design or domain discussion tailored to the product team",
                "Behavioral conversation about collaboration, learning, and customer-centered work",
            ],
            "focus": ["Correct and readable code", "Depth in project experience", "Product thinking and collaboration"],
        },
    },
    {
        "name": "Uber",
        "role": "Software Engineer",
        "description": (
            "Uber software engineers build real-time mobility, delivery, and marketplace systems operating across "
            "many regions. The work spans reliable backend services, mobile and web products, and data-intensive "
            "platforms, where engineers balance latency, availability, safety, and rapid product iteration."
        ),
        "requirements": {
            "core_skills": [
                "Data Structures & Algorithms",
                "Java or Go or Python or C++",
                "Backend Service Design",
                "Distributed Systems Fundamentals",
                "Databases & Data Modeling",
                "Testing and Debugging",
            ],
            "minimum_bar": "Strong coding skills, clear reasoning about correctness and complexity, and the ability to explain engineering trade-offs.",
            "nice_to_have": ["Kafka", "Microservices", "Cloud Infrastructure", "Geospatial Systems", "Real-Time Data"],
        },
        "interview_pattern": {
            "rounds": [
                "Technical phone screen with one or more coding problems",
                "Coding interviews focused on algorithms, data structures, and code quality",
                "System or service-design discussion for the role and level",
                "Behavioral interview covering collaboration, ownership, and customer or marketplace impact",
            ],
            "focus": ["Efficient problem solving", "Reliable service design", "Ownership and impact"],
        },
    },
    {
        "name": "Salesforce",
        "role": "Software Engineering AMTS",
        "description": (
            "Salesforce engineers build cloud software for customer relationship management, data, and business "
            "workflows. Early-career developers contribute to multi-tenant services and product features, working "
            "with established engineering practices and emphasizing trust, reliability, accessibility, and teamwork."
        ),
        "requirements": {
            "core_skills": [
                "Data Structures & Algorithms",
                "Java or JavaScript or Python",
                "Object-Oriented Design",
                "Web Services & REST APIs",
                "Databases & SQL",
                "Testing and Collaboration",
            ],
            "minimum_bar": "Solid programming fundamentals, ability to build and test maintainable software, and clear communication.",
            "nice_to_have": ["Apex", "React", "Cloud Platforms", "Distributed Systems", "CI/CD"],
        },
        "interview_pattern": {
            "rounds": [
                "Recruiter screen and role-specific online coding assessment when used",
                "Technical coding interview covering algorithms and software fundamentals",
                "Technical discussion of projects, APIs, or service design",
                "Behavioral interview focused on teamwork, trust, and customer success",
            ],
            "focus": ["Maintainable coding", "Cloud product fundamentals", "Communication and trust"],
        },
    },
    {
        "name": "Goldman Sachs",
        "role": "Engineering Analyst",
        "description": (
            "Goldman Sachs engineering analysts build software and data platforms used across financial services. "
            "Teams work on transaction processing, risk, analytics, and internal tools, requiring disciplined "
            "engineering, attention to correctness and security, and effective partnership with business teams."
        ),
        "requirements": {
            "core_skills": [
                "Data Structures & Algorithms",
                "Java or Python or C++",
                "Object-Oriented Programming",
                "Databases & SQL",
                "Operating Systems",
                "Software Design and Testing",
            ],
            "minimum_bar": "Strong programming fundamentals, careful reasoning about correctness, and interest in applying technology to financial systems.",
            "nice_to_have": ["Concurrency", "Distributed Systems", "Linux", "Data Engineering", "Financial Markets"],
        },
        "interview_pattern": {
            "rounds": [
                "Online assessment with coding and, for some programs, aptitude questions",
                "Technical interviews on coding, data structures, and computer science fundamentals",
                "Project or domain discussion with engineers from the team",
                "Behavioral and motivational discussion about teamwork and interest in financial technology",
            ],
            "focus": ["Coding accuracy", "Core CS fundamentals", "Attention to detail and communication"],
        },
    },
    {
        "name": "Atlassian",
        "role": "Software Engineer",
        "description": (
            "Atlassian engineers build collaboration and developer-productivity products such as Jira and Confluence. "
            "New graduates contribute across cloud services and product experiences, with an emphasis on solving "
            "customer problems, working openly, and delivering maintainable software in collaborative teams."
        ),
        "requirements": {
            "core_skills": [
                "Data Structures & Algorithms",
                "Java or Kotlin or TypeScript",
                "Object-Oriented Design",
                "Web Services & REST APIs",
                "Databases",
                "Testing and Team Collaboration",
            ],
            "minimum_bar": "Clear coding fundamentals, ability to explain design decisions, and evidence of collaborative software development.",
            "nice_to_have": ["React", "Cloud Services", "Distributed Systems", "Agile Practices", "Open Source"],
        },
        "interview_pattern": {
            "rounds": [
                "Recruiter or hiring-team conversation about role fit and experience",
                "Coding or practical problem-solving interview",
                "System-design or technical deep dive appropriate to level",
                "Values and behavioral conversation, sometimes using a work-sample format",
            ],
            "focus": ["Practical problem solving", "Collaborative communication", "Customer impact and team values"],
        },
    },
    {
        "name": "Stripe",
        "role": "Software Engineer",
        "description": (
            "Stripe engineers build programmable financial infrastructure, including APIs and services for online "
            "payments and business operations. Engineers are expected to reason carefully about correctness, "
            "security, reliability, and developer experience while shipping clear, well-tested software."
        ),
        "requirements": {
            "core_skills": [
                "Data Structures & Algorithms",
                "Ruby or Java or Go or TypeScript",
                "API Design",
                "Databases & Data Modeling",
                "Testing and Debugging",
                "Distributed Systems Fundamentals",
            ],
            "minimum_bar": "Strong programming fundamentals and careful technical reasoning, with an ability to communicate trade-offs and edge cases.",
            "nice_to_have": ["Payments", "Security", "Reliability Engineering", "Distributed Systems", "Developer Tools"],
        },
        "interview_pattern": {
            "rounds": [
                "Initial technical screen with coding or practical programming",
                "Technical rounds exploring problem solving, implementation, and engineering judgment",
                "Design or API discussion focused on reliability and correctness",
                "Behavioral conversation about user empathy, collaboration, and ownership",
            ],
            "focus": ["Correctness and edge cases", "Reliable API design", "Clear written and verbal communication"],
        },
    },
    {
        "name": "PayPal",
        "role": "Software Engineer",
        "description": (
            "PayPal engineers develop digital payments and commerce products used by consumers and merchants. "
            "The work includes secure transaction services, APIs, and customer-facing applications, requiring "
            "reliable implementation, attention to privacy and risk, and collaboration across engineering teams."
        ),
        "requirements": {
            "core_skills": [
                "Data Structures & Algorithms",
                "Java or C++ or Python",
                "Object-Oriented Design",
                "REST APIs",
                "Databases & SQL",
                "Computer Security Fundamentals",
            ],
            "minimum_bar": "Solid coding and debugging ability, sound knowledge of core CS, and care for secure, dependable software.",
            "nice_to_have": ["Microservices", "Cloud Platforms", "Payments", "Concurrency", "Automated Testing"],
        },
        "interview_pattern": {
            "rounds": [
                "Online coding assessment or technical phone screen",
                "Coding interviews covering algorithms and implementation quality",
                "Technical discussion of APIs, databases, or service design",
                "Behavioral interview about teamwork, customer focus, and responsible engineering",
            ],
            "focus": ["Algorithmic fundamentals", "Secure and reliable services", "Communication and customer focus"],
        },
    },
    {
        "name": "Oracle",
        "role": "Software Developer",
        "description": (
            "Oracle software developers build database, cloud infrastructure, and enterprise application products. "
            "Early-career engineers work on scalable software and services, applying core programming, database, "
            "and system knowledge while collaborating with globally distributed teams."
        ),
        "requirements": {
            "core_skills": [
                "Data Structures & Algorithms",
                "Java or C++ or Python",
                "Object-Oriented Programming",
                "Databases & SQL",
                "Operating Systems",
                "Software Testing",
            ],
            "minimum_bar": "Strong foundational coding, understanding of databases and core CS, and the ability to explain a technical solution.",
            "nice_to_have": ["Oracle Database", "Cloud Infrastructure", "Linux", "Distributed Systems", "Microservices"],
        },
        "interview_pattern": {
            "rounds": [
                "Online assessment or recruiter technical screen",
                "Technical coding rounds on algorithms and programming fundamentals",
                "Team-specific discussion of databases, cloud, or software design",
                "Behavioral conversation about collaboration and learning",
            ],
            "focus": ["Programming fundamentals", "Database and systems knowledge", "Technical clarity"],
        },
    },
    {
        "name": "IBM",
        "role": "Entry-Level Software Developer",
        "description": (
            "IBM developers contribute to enterprise software, hybrid-cloud platforms, consulting solutions, and "
            "research-driven products. Early-career work may span application development and infrastructure, "
            "with a focus on engineering quality, client needs, collaboration, and continuous learning."
        ),
        "requirements": {
            "core_skills": [
                "Programming Fundamentals",
                "Java or Python or JavaScript",
                "Data Structures & Algorithms",
                "Computer Science Fundamentals",
                "Git and Software Testing",
                "Communication",
            ],
            "minimum_bar": "Demonstrated programming ability, a sound grasp of core CS concepts, and clear communication in a team setting.",
            "nice_to_have": ["Cloud Computing", "Linux", "Containers", "AI and Data", "Agile Development"],
        },
        "interview_pattern": {
            "rounds": [
                "Application review and online coding or aptitude assessment depending on the role",
                "Technical interview covering coding and core software concepts",
                "Project or client-scenario discussion",
                "Behavioral conversation about teamwork, adaptability, and learning",
            ],
            "focus": ["Foundational coding", "Client-oriented problem solving", "Collaboration and learning agility"],
        },
    },
    {
        "name": "Samsung",
        "role": "Software Engineer",
        "description": (
            "Samsung software engineers develop mobile, device, platform, and cloud-connected products. "
            "Depending on the team, early-career work can involve Android applications, embedded software, "
            "device services, or data platforms, with attention to performance, compatibility, and product quality."
        ),
        "requirements": {
            "core_skills": [
                "Data Structures & Algorithms",
                "C++ or Java or Kotlin",
                "Operating Systems",
                "Object-Oriented Programming",
                "Debugging and Testing",
                "Computer Architecture Fundamentals",
            ],
            "minimum_bar": "Good coding and debugging skills, solid computer science fundamentals, and the ability to work through practical technical problems.",
            "nice_to_have": ["Android", "Embedded Systems", "Linux", "Concurrency", "Mobile Development"],
        },
        "interview_pattern": {
            "rounds": [
                "Coding test or online assessment, varying by region and business unit",
                "Technical interviews on algorithms and programming fundamentals",
                "Role-specific discussion of operating systems, mobile, embedded, or platform topics",
                "Behavioral or team-fit conversation",
            ],
            "focus": ["Problem solving", "Role-specific systems knowledge", "Debugging and product quality"],
        },
    },
    {
        "name": "Intel",
        "role": "Software Engineer",
        "description": (
            "Intel software engineers build software and platforms around processors, data centers, graphics, and "
            "client devices. Early-career roles may involve systems software, developer tools, firmware, or cloud "
            "software, requiring attention to performance, correctness, and hardware-software interaction."
        ),
        "requirements": {
            "core_skills": [
                "C or C++ or Python",
                "Data Structures & Algorithms",
                "Operating Systems",
                "Computer Architecture",
                "Concurrency and Memory Fundamentals",
                "Testing and Debugging",
            ],
            "minimum_bar": "Strong coding fundamentals and systems knowledge, with the ability to reason about performance and debug technical issues.",
            "nice_to_have": ["Linux", "Embedded Systems", "Compilers", "GPU Computing", "Low-Level Optimization"],
        },
        "interview_pattern": {
            "rounds": [
                "Recruiter or technical phone screen",
                "Coding interview covering algorithms and implementation",
                "Systems-focused technical discussion related to the role",
                "Behavioral interview about teamwork, problem solving, and learning",
            ],
            "focus": ["Systems fundamentals", "Performance and correctness", "Hands-on debugging"],
        },
    },
    {
        "name": "Qualcomm",
        "role": "Software Engineer",
        "description": (
            "Qualcomm engineers develop software and platforms for mobile, wireless, automotive, and connected "
            "devices. Early-career teams may work on embedded systems, modem or device software, Android, or "
            "developer platforms, where low-level fundamentals and reliable implementation matter."
        ),
        "requirements": {
            "core_skills": [
                "C or C++",
                "Data Structures & Algorithms",
                "Operating Systems",
                "Embedded Systems Fundamentals",
                "Computer Architecture",
                "Debugging and Testing",
            ],
            "minimum_bar": "Confident C/C++ programming, solid systems fundamentals, and the ability to explain code behavior and debugging steps.",
            "nice_to_have": ["Wireless Communications", "Linux", "Android", "Real-Time Systems", "Concurrency"],
        },
        "interview_pattern": {
            "rounds": [
                "Coding assessment or technical screen",
                "Technical interviews on C/C++, data structures, and algorithms",
                "Role-specific discussion of operating systems, embedded software, or wireless fundamentals",
                "Behavioral and team-fit conversation",
            ],
            "focus": ["Low-level programming", "Core systems knowledge", "Debugging and technical depth"],
        },
    },
    {
        "name": "Netflix",
        "role": "Software Engineer",
        "description": (
            "Netflix software engineers build the streaming product and the systems that support content delivery, "
            "personalization, studio workflows, and global operations. Teams value independent judgment, reliable "
            "systems, strong product context, and high-quality execution; hiring processes vary by team and level."
        ),
        "requirements": {
            "core_skills": [
                "Data Structures & Algorithms",
                "Java or Kotlin or Python or TypeScript",
                "Backend or Product Engineering",
                "Distributed Systems Fundamentals",
                "Databases and Data Modeling",
                "Testing and Operational Quality",
            ],
            "minimum_bar": "Strong software engineering fundamentals, thoughtful technical decision-making, and the ability to explain individual impact.",
            "nice_to_have": ["Streaming Systems", "Cloud Infrastructure", "Personalization", "Observability", "Media Technology"],
        },
        "interview_pattern": {
            "rounds": [
                "Recruiter conversation about experience and role alignment",
                "Technical screen with coding or a practical engineering problem",
                "Team interviews exploring system design, projects, and role-specific expertise",
                "Behavioral conversations about judgment, collaboration, and impact",
            ],
            "focus": ["Technical depth", "Independent ownership", "Product judgment and clear communication"],
        },
    },
    {
        "name": "Meta",
        "role": "Software Engineer",
        "description": (
            "Meta software engineers build social, messaging, immersive, and infrastructure products used at global "
            "scale. Early-career engineers work across product and platform teams, applying strong coding skills, "
            "iterative development, and attention to performance, reliability, and user impact."
        ),
        "requirements": {
            "core_skills": [
                "Data Structures & Algorithms",
                "C++ or Java or Python",
                "Object-Oriented Design",
                "Distributed Systems Fundamentals",
                "Software Testing",
                "Communication and Collaboration",
            ],
            "minimum_bar": "Consistent ability to solve coding problems, write clear code, and discuss complexity, testing, and design choices.",
            "nice_to_have": ["React", "Machine Learning", "Large-Scale Systems", "Mobile Development", "Open Source"],
        },
        "interview_pattern": {
            "rounds": [
                "Initial technical screen with coding problems",
                "Technical coding interviews focused on algorithms and data structures",
                "Behavioral interview covering collaboration, impact, and role motivation",
                "System-design discussion when appropriate to the level and team",
            ],
            "focus": ["Fast, correct problem solving", "Communication while coding", "Impact and collaboration"],
        },
    },
]


def chunk_text(text: str, chunk_size: int = CHUNK_SIZE, overlap: int = CHUNK_OVERLAP) -> list[str]:
    """Split text into overlapping, word-boundary-aligned chunks."""
    clean = " ".join(text.split())
    if not clean:
        return []
    if len(clean) <= chunk_size:
        return [clean]

    chunks: list[str] = []
    start = 0
    while start < len(clean):
        end = min(start + chunk_size, len(clean))
        if end < len(clean):
            space = clean.rfind(" ", start + chunk_size // 2, end)
            if space > start:
                end = space
        chunk = clean[start:end].strip()
        if chunk:
            chunks.append(chunk)
        if end >= len(clean):
            break
        start = max(end - overlap, start + 1)
    return chunks


def build_company_chunks(company: schemas.CompanyCreate) -> list[dict[str, str]]:
    """Build titled document chunks covering JD, requirements, and interview pattern."""
    sections: list[tuple[str, str]] = [("job_description", company.description)]
    if company.requirements:
        req = company.requirements
        core = ", ".join(req.get("core_skills", [])) if isinstance(req.get("core_skills"), list) else str(req.get("core_skills", ""))
        nice = ", ".join(req.get("nice_to_have", [])) if isinstance(req.get("nice_to_have"), list) else str(req.get("nice_to_have", ""))
        sections.append((
            "requirements",
            f"Core skills required: {core}. Minimum bar: {req.get('minimum_bar', '')}. Nice to have: {nice}.",
        ))
    if company.interview_pattern:
        pat = company.interview_pattern
        rounds = "; ".join(pat.get("rounds", [])) if isinstance(pat.get("rounds"), list) else str(pat.get("rounds", ""))
        focus = ", ".join(pat.get("focus", [])) if isinstance(pat.get("focus"), list) else str(pat.get("focus", ""))
        sections.append((
            "interview_pattern",
            f"Interview rounds: {rounds}. Evaluation focus: {focus}.",
        ))

    chunks: list[dict[str, str]] = []
    for section, content in sections:
        for index, piece in enumerate(chunk_text(content)):
            chunks.append({
                "section": section,
                "chunk_index": index,
                "document": f"{company.name} — {company.role} [{section.replace('_', ' ')}]: {piece}",
            })
    return chunks


def _delete_company_chunks(company_id: int) -> None:
    collection = get_company_collection()
    try:
        existing = collection.get(where={"company_id": company_id}, include=[])
        if existing and existing.get("ids"):
            collection.delete(ids=existing["ids"])
    except Exception as e:
        logger.warning("Could not clear existing Chroma chunks for company %s: %s", company_id, e)


def add_company(db: Session, payload: schemas.CompanyCreate, is_custom: bool = True) -> tuple[models.Company, int]:
    """Upsert a company in SQL and replace its embedded chunks in ChromaDB."""
    company = db.query(models.Company).filter(models.Company.name == payload.name).first()
    if not company:
        company = models.Company(name=payload.name)
        db.add(company)
    company.role = payload.role
    company.description = payload.description
    company.requirements = payload.requirements or {}
    company.interview_pattern = payload.interview_pattern or {}
    company.is_custom = is_custom
    db.commit()
    db.refresh(company)

    chunks = build_company_chunks(payload)
    _delete_company_chunks(company.id)
    if chunks:
        collection = get_company_collection()
        collection.upsert(
            ids=[f"company-{company.id}-{c['section']}-{c['chunk_index']}" for c in chunks],
            documents=[c["document"] for c in chunks],
            metadatas=[
                {
                    "company_id": company.id,
                    "company_name": company.name,
                    "role": company.role,
                    "section": c["section"],
                    "chunk_index": c["chunk_index"],
                    "is_custom": is_custom,
                }
                for c in chunks
            ],
        )
    logger.info("Stored company %s (%s chunks) in SQL and ChromaDB", company.name, len(chunks))
    return company, len(chunks)


def seed_default_companies(db: Session) -> list[tuple[models.Company, int]]:
    """Idempotently seed the twenty default target companies."""
    results = []
    for raw in SEED_COMPANIES:
        payload = schemas.CompanyCreate(**raw)
        results.append(add_company(db, payload, is_custom=False))
    return results


def resolve_companies(
    db: Session,
    company_ids: list[int] | None = None,
    company_names: list[str] | None = None,
) -> list[models.Company]:
    """Resolve target companies by explicit IDs or by names from target_roles."""
    if company_ids:
        found = db.query(models.Company).filter(models.Company.id.in_(company_ids)).all()
        by_id = {c.id: c for c in found}
        return [by_id[i] for i in company_ids if i in by_id]

    if company_names:
        normalized = {n.strip().lower(): n for n in company_names if isinstance(n, str)}
        all_companies = db.query(models.Company).all()
        matched: list[models.Company] = []
        for company in all_companies:
            if company.name.strip().lower() in normalized:
                matched.append(company)
        if matched:
            return matched
    return []


def retrieve_company_chunks(companies: list[models.Company], n_results: int = 4) -> list[str]:
    """Semantic retrieval of relevant JD/interview chunks from ChromaDB."""
    collection = get_company_collection()
    retrieved: list[str] = []
    for company in companies:
        query = f"{company.name} {company.role} required skills interview pattern"
        try:
            result = collection.query(
                query_texts=[query],
                where={"company_id": company.id},
                n_results=n_results,
            )
            docs = (result.get("documents") or [[]])[0] or []
            retrieved.extend(docs)
        except Exception as e:
            logger.warning("Chroma query failed for company %s: %s", company.name, e)
            try:
                result = collection.get(where={"company_id": company.id}, include=["documents"])
                retrieved.extend((result.get("documents") or [])[:n_results])
            except Exception as inner:
                logger.warning("Chroma fallback get failed for company %s: %s", company.name, inner)
    return retrieved


def serialize_company(company: models.Company, chunks_stored: int = 0) -> schemas.CompanyOut:
    return schemas.CompanyOut(
        id=company.id,
        name=company.name,
        role=company.role,
        description=company.description,
        is_custom=bool(company.is_custom),
        chunks_stored=chunks_stored,
    )


def count_chunks_for_company(company_id: int) -> int:
    try:
        result = get_company_collection().get(where={"company_id": company_id}, include=[])
        return len(result.get("ids") or [])
    except Exception:
        return 0
