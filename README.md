# Job Portal Application

A comprehensive job portal web application built with Node.js, Express, and MySQL. This platform allows job seekers to find and apply for jobs, while recruiters can post jobs and review applications.

## Features

- **Job Seekers:**
  - User registration and authentication
  - Profile management with photo and document uploads
  - Job search and application
  - Application tracking
  - Resume and cover letter management

- **Recruiters:**
  - Job posting and management
  - Application review and management
  - Candidate profile viewing

## Prerequisites

Before you begin, ensure you have the following installed:
- [Node.js](https://nodejs.org/) (version 14 or higher)
- [MySQL](https://www.mysql.com/) (version 5.7 or higher)
- [npm](https://www.npmjs.com/) (comes with Node.js)

## Installation

### 1. Clone the Repository

```bash
git clone <your-repository-url>
cd sonali-project2
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Database Configuration

Create a MySQL database and update the configuration in `config/connection.js`:

```javascript
const pool = mysql.createPool({
    host: 'localhost',
    user: 'hirehub',      
    password: '', /// your password     
    database: 'hirehub',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

```

### 4. Import Database

Import the SQL backup file located at `db/backup.sql`:

```bash
mysql -u your_mysql_username -p job_portal < db/backup.sql
```

### 5. Run the Application

```bash
npm start
```

The application will be available at `http://localhost:3000`
